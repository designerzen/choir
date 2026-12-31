"""Fit VocalSet performance controls and a tiny spectral residual network.

Pass the directory of VocalSet WAVs and the directory of dry calibration
renders from calibrate.mjs. No waveform or absolute melody is exported.
"""
from pathlib import Path
import sys, json
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import least_squares

groups = ["f3 f5 f6 f7", "f2 f4 f8 f9", "m6 m7 m9 m11", "m3 m4 m8 m10"]
vowels = "uoaei"


def performance(rows, singer):
    candidates, speeds = [], [[], []]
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
                candidates.append((np.std(wobble), rate, z))
    _, rate, z = max(candidates, key=lambda r: r[0])
    return dict(rate=round(rate, 3), travel=[round(float(np.median(a)), 4) for a in speeds],
                traces=np.rint(np.clip(z[:, ::2], -3, 3)*40).astype(int).tolist())


def bands(freq, power):
    a = np.array([power[(freq >= l) & (freq < h)].sum() for l,h in
                  [(75,700), (700,2400), (2400,7000)]])
    return 10*np.log10(1e-8 + a / max(a.sum(), 1e-20))


def fit(rows, folder):
    inputs, targets = [], []
    for path in sorted(folder.glob("train-*.raw")):
        section, vowel, note = map(int, path.stem.split("-")[1:])
        samples = np.fromfile(path, "<f4")
        freq = np.fft.rfftfreq(len(samples), 1/44100)
        base = bands(freq, abs(np.fft.rfft(samples*np.hanning(len(samples))))**2)
        ref = []
        for _, singer, kind, style, v, _, frames in rows:
            if singer not in groups[section].split() or v != vowels[vowel] or "piano" in style:
                continue
            for _, hz, _, partial in frames[::4]:
                if hz and abs(69+12*np.log2(hz/440)-note) < 1.6:
                    ref.append(bands(hz*np.arange(1, len(partial)+1), 10**(partial/10)))
        if len(ref) > 5:
            inputs.append([*np.eye(4)[section], *np.eye(5)[vowel], (note-60)/18, 1])
            targets.append(np.clip(np.median(ref, axis=0)-base, -7, 7))
    x, y = np.array(inputs), np.array(targets)
    def predict(p):
        return np.tanh(x @ p[:88].reshape(11,8)) @ p[88:].reshape(8,3)
    train = np.arange(len(y)) % 5 != 2
    def residual(p):
        return np.r_[(predict(p)[train]-y[train]).ravel(), .6*p]
    p = least_squares(residual, np.random.default_rng(2).normal(0,.25,112), max_nfev=65).x
    print("held-out band MAE, dB", len(y[~train]), np.mean(abs(y[~train])), np.mean(abs((predict(p)-y)[~train])))
    return np.round(p, 5).tolist()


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
