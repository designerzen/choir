"""Fit VocalSet performance controls and a tiny spectral residual network.

Pass the directory of VocalSet WAVs and the directory of dry calibration
renders from calibrate.mjs. No waveform or absolute melody is exported.
"""
from pathlib import Path
import sys, json
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import minimize

groups = ["f3 f5 f6 f7", "f2 f4 f8 f9", "m6 m7 m9 m11", "m3 m4 m8 m10"]
vowels = "uoaei"


def performance(rows, singer):
    candidates, speeds = [], [[], []]
    edges = [[], []]
    for _, s, kind, style, vowel, hop, frames in rows:
        if s != singer:
            continue
        pitch = np.array([f[1] for f in frames])
        valid = np.flatnonzero(pitch)
        if len(valid) < 30:
            continue
        midi = 12 * np.log2(np.maximum(1, pitch))
        if kind != "long":
            # Measure 20–80% travel across isolated steps or skips.
            for i in valid[::3]:
                seg = midi[i:i+11]
                if len(seg) < 11 or min(seg) < 50:
                    continue
                delta = seg[-1] - seg[0]
                if 1.3 < abs(delta) < 6 and max(abs(np.diff(seg))) < 1.7:
                    part = (seg - seg[0]) / delta
                    if part[3] < .25 and part[7] > .75:
                        speeds[int(abs(delta) > 2.6)].append(hop * (1 + sum((part > .2) & (part < .8))))
            continue
        # Extract only connected, single-pitch regions. Keep pitch in cents
        # relative to the interior and loudness in dB, never the sung notes.
        jumps = np.where(abs(np.diff(midi)) > 1.1)[0] + 1
        for indices in np.split(np.arange(len(frames)), jumps):
            if len(indices) < 80 or min(pitch[indices]) == 0:
                continue
            level = 20*np.log10([frames[i][2] for i in indices])
            level -= np.median(level[20:-20])
            cents = 100*(midi[indices]-np.median(midi[indices[20:-20]]))
            for side, step in enumerate([1, -1]):
                db, deviation = level[::step][:20], cents[::step][:20]
                if db[0] < -5 and max(abs(deviation)) < 130:
                    edges[side].append(np.stack([deviation, db]))
        for i in valid[::12]:
            f = frames[i:i+96]
            m = midi[i:i+96]
            if len(f) < 96 or np.ptp(m) > 1.6 or any(r[3] is None for r in f):
                continue
            level = 20*np.log10([r[2] for r in f])
            tilt = np.array([np.mean(r[3][3:7])-np.mean(r[3][:3]) for r in f])
            wobble = gaussian_filter1d(m, 1) - gaussian_filter1d(m, 5)
            rate = np.argmax(abs(np.fft.rfft(wobble*np.hanning(96))))/(96*hop)
            if 4 <= rate <= 8:
                z = np.stack([wobble, gaussian_filter1d(level, 3), gaussian_filter1d(tilt, 3)])
                z -= z.mean(1, keepdims=True)
                z /= np.maximum(z.std(1, keepdims=True), [[.04], [1], [2]])
                candidates.append((np.std(wobble), rate, z, vowel, style, i))
    # Retain several takes, from restrained to full vibrato. Never loop
    # a single recording or select two nearly identical windows.
    ordered = sorted(candidates, key=lambda r: (r[0], r[3], r[4], r[5]))
    bank = []
    for q in [.68, .4, .9, .55, .8, .28, .97, .48]:
        if not ordered:
            break
        _, rate, z, vowel, style, i = ordered[int(q*(len(ordered)-1))]
        bank.append(dict(rate=round(rate, 3),
                         traces=np.rint(np.clip(z[:, ::2], -3, 3)*40).astype(int).tolist()))
        ordered = [r for r in ordered if (r[3],r[4]) != (vowel,style) or abs(r[5]-i) >= 72]
    if len(bank) < 2:
        raise ValueError(f"Insufficient stable vowels for {singer}")
    contours = []
    for collection in edges:
        if not collection:
            raise ValueError(f"Missing attack or release for {singer}")
        contours.append(np.median(collection, axis=0).round(1).tolist())
    return dict(bank=bank, edges=contours, travel=[round(float(np.median(a)), 4) for a in speeds])


# Match the complex response of the four complementary crossovers in air.assembly.ts.
cuts = np.array([700, 1400, 2400, 4000])


def spectrum(freq, power):
    valid = (freq >= 75) & (freq < 7000)
    return np.bincount(np.searchsorted(cuts, freq[valid]), power[valid], minlength=5)


def db(power):
    return 10*np.log10(1e-5 + power / np.maximum(power.sum(-1, keepdims=True), 1e-20))


def fit(rows, folder):
    refs = {}
    for _, singer, _, style, v, _, frames in rows:
        section = next((i for i, group in enumerate(groups) if singer in group.split()), None)
        if section is None:
            continue
        for _, hz, _, partial in frames[::4]:
            if not hz:
                continue
            pitch = 69+12*np.log2(hz/440)
            level = 4 if "piano" in style else 10 if "forte" in style else 7
            ref = db(spectrum(hz*np.arange(1, len(partial)+1), 10**(partial/10)))
            for note in range(int(pitch)-1, int(pitch)+3):
                if abs(note-pitch) < 1.6:
                    refs.setdefault((section, vowels.index(v), note, level), []).append(ref)

    inputs, targets, matrices, held = [], [], [], []
    freq = np.fft.rfftfreq(16384, 1/44100)
    z = np.exp(-2j*np.pi*freq[:, None]/44100)
    pole = np.exp(-2*np.pi*cuts/44100)
    lp = (1-pole)/(1-z*pole)
    response = np.diff(lp, axis=1, prepend=0, append=1)
    cross = (response[:,:,None] * response[:,None,:].conj()).real
    masks = [(freq >= a) & (freq < b) for a,b in zip([75,*cuts], [*cuts,7000])]
    for path in sorted(folder.glob("train-*-*-*-*.raw")):
        section, vowel, note, level = map(int, path.stem.split("-")[1:])
        ref = refs.get((section, vowel, note, level), [])
        if len(ref) < 6:
            continue
        samples = np.fromfile(path, "<f4")
        power = abs(np.fft.rfft(samples*np.hanning(len(samples))))**2
        matrices.append([np.einsum("i,ijk->jk", power[m], cross[m]) for m in masks])
        inputs.append([*np.eye(4)[section], *np.eye(5)[vowel], (note-60)/18, (level-7)/3, 1])
        targets.append(np.median(ref, axis=0))
        # Keep all dynamics of a given note/vowel together.
        held.append((section + vowel + note) % 5 == 2)
    x, y, q, held = map(np.array, (inputs, targets, matrices, held))
    if not held.any() or held.all():
        raise ValueError("Regenerate calibration data with tools/calibrate.mjs")
    # Optimise the measured output spectrum through the actual filter response.
    def loss(p, report=False):
        a, b = p[:192].reshape(12,16), p[192:].reshape(16,5)
        h = np.tanh(x @ a)
        control = np.tanh(h @ b)
        gain = 10**(0.4*control)
        qg = np.einsum("nbij,nj->nbi", q, gain)
        power = np.einsum("nbi,ni->nb", qg, gain)
        err = db(power)-y
        if report:
            return np.mean(abs(err[held]))
        err[held] = 0
        # Smooth absolute error limits the influence of missing harmonics.
        norm = np.sqrt(1+err**2)
        total = power.sum(1, keepdims=True)
        d = (10/np.log(10)) * (err/norm) / (power + 1e-5*total)
        d -= (d*power).sum(1, keepdims=True)/total
        grad = 2*np.einsum("nb,nbi->ni", d, qg)*gain*(0.4*np.log(10))*(1-control**2)
        gradient = np.r_[(x.T @ ((grad @ b.T)*(1-h*h))).ravel(), (h.T @ grad).ravel()]
        return norm.sum()+0.8*(p@p), gradient+1.6*p
    p = minimize(loss, np.random.default_rng(2).normal(0,.2,272), jac=True,
                 method="L-BFGS-B", options={"maxiter": 400}).x
    print("held-out band MAE, dB", held.sum(), loss(p*0, True), loss(p, True))
    return np.round(p, 6).tolist()


def export(rows, folder):
    data = [performance(rows, s) for g in groups for s in g.split()]
    weights = fit(rows, folder)
    Path("src/performance.ts").write_text(
        "// Derived from VocalSet (CC BY 4.0), see THIRD_PARTY_NOTICES.md and tools/fit.py.\n"
        + "export const gestures = " + json.dumps(data, allow_nan=False) + "\n"
        + "export const weights = " + json.dumps(weights) + "\n")


if __name__ == "__main__":
    from measure import work
    from multiprocessing import Pool
    files = Path(sys.argv[1]).rglob("*.wav")
    with Pool(4) as pool:
        export([r for r in pool.imap(work, ((f.stem, f.read_bytes()) for f in files)) if r], Path(sys.argv[2]))
