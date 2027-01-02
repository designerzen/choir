"""Fit an 8-band Hybrid neural timbre model from the Choral Singing Dataset (CSD).

Reads the 48 close-mic SATB tracks directly from ChoralSingingDataset.zip (CC BY 4.0)
and dry calibration renders from tools/calibrate.mjs, then updates the `weights`
export in src/performance.ts while preserving the VocalSet `gestures` bank.
No audio samples or melodies are exported.
"""
from pathlib import Path
import io, json, re, sys, zipfile
import numpy as np
from scipy.io import wavfile
from scipy.optimize import minimize
from measure import f0

FS = 44100
CUTS = np.array([350, 700, 1100, 1600, 2300, 3200, 4800])
SECTIONS = {"soprano": 0, "alto": 1, "tenor": 2, "bass": 3}
RANGES = [(180, 1100), (140, 820), (105, 560), (65, 420)]
# Approximate F1/F2 spectral centroid targets for vowel proximity (Oo, Oh, Ah, Eh, Ee)
VOWEL_CENTROID = np.array([450.0, 700.0, 1050.0, 1450.0, 1950.0])


def spectrum8(freq, power):
    valid = (freq >= 75) & (freq < 8000)
    return np.bincount(np.searchsorted(CUTS, freq[valid]), power[valid], minlength=8)


def db(power):
    return 10 * np.log10(1e-5 + power / np.maximum(power.sum(-1, keepdims=True), 1e-20))


def extract_csd(zip_path: Path):
    refs = {}
    with zipfile.ZipFile(zip_path) as zf:
        wavs = [n for n in zf.namelist() if n.lower().endswith(".wav")]
        print(f"Scanning {len(wavs)} CSD tracks from {zip_path.name}...")
        for name in sorted(wavs):
            m = re.search(r"_(soprano|alto|tenor|bass)_(\d+)\.wav$", name, re.I)
            if not m:
                continue
            section = SECTIONS[m.group(1).lower()]
            lo, hi = RANGES[section]
            fs, x = wavfile.read(io.BytesIO(zf.read(name)))
            x = x.astype(np.float64)
            if abs(x).max() > 2:
                x /= 32768.0
            if x.ndim > 1:
                x = x.mean(1)
            if fs != FS:
                continue
            N, H = 4096, 4096
            win = np.hanning(N)
            freq = np.fft.rfftfreq(N, 1 / fs)
            voiced_rms = []
            frames = []
            ref_rms = np.sqrt(np.mean(x * x)) + 1e-9
            for i in range(0, len(x) - N, H):
                fr = x[i : i + N]
                r = np.sqrt(np.mean(fr * fr))
                if r < 0.25 * ref_rms:
                    continue
                hz, _ = f0(fr, fs, lo, hi)
                if not hz:
                    continue
                P = np.abs(np.fft.rfft(fr * win)) ** 2
                band = spectrum8(freq, P)
                if band.sum() <= 1e-12:
                    continue
                voiced_rms.append(r)
                # Classify vowel proximity from mid-band spectral centroid (250–2800 Hz)
                mid = (freq >= 250) & (freq <= 2800)
                centroid = np.sum(freq[mid] * P[mid]) / (np.sum(P[mid]) + 1e-12)
                v_idx = int(np.argmin(np.abs(VOWEL_CENTROID - centroid)))
                frames.append((hz, r, v_idx, db(band)))
            if len(voiced_rms) < 10:
                continue
            p33, p66 = np.percentile(voiced_rms, [33, 66])
            for hz, r, v_idx, spec_db in frames:
                pitch = 69 + 12 * np.log2(hz / 440.0)
                level = 4 if r < p33 else 10 if r > p66 else 7
                for note in range(int(pitch) - 2, int(pitch) + 3):
                    if abs(note - pitch) < 2.1:
                        refs.setdefault((section, v_idx, note, level), []).append(spec_db)
                        # Also pool section+note+level as a vowel-agnostic fallback
                        refs.setdefault((section, -1, note, level), []).append(spec_db)
    print(f"Collected {len(refs)} (section, vowel, note, dynamic) reference buckets.")
    return refs


def train_8band(refs, cal_folder: Path):
    inputs, targets, matrices, held = [], [], [], []
    freq = np.fft.rfftfreq(16384, 1 / FS)
    z = np.exp(-2j * np.pi * freq[:, None] / FS)
    pole = np.exp(-2 * np.pi * CUTS / FS)
    lp = (1 - pole) / (1 - z * pole)
    response = np.diff(lp, axis=1, prepend=0, append=1)
    cross = (response[:, :, None] * response[:, None, :].conj()).real
    masks = [(freq >= a) & (freq < b) for a, b in zip([75, *CUTS], [*CUTS, 8000])]

    for path in sorted(cal_folder.glob("train-*-*-*-*.raw")):
        section, vowel, note, level = map(int, path.stem.split("-")[1:])
        ref = refs.get((section, vowel, note, level), [])
        if len(ref) < 4:
            ref = refs.get((section, -1, note, level), [])
        if len(ref) < 4:
            continue
        samples = np.fromfile(path, "<f4")
        power = np.abs(np.fft.rfft(samples * np.hanning(len(samples)))) ** 2
        matrices.append([np.einsum("i,ijk->jk", power[m], cross[m]) for m in masks])
        inputs.append([*np.eye(4)[section], *np.eye(5)[vowel], (note - 60) / 18, (level - 7) / 3, 1])
        targets.append(np.median(ref, axis=0))
        held.append((section + vowel + note) % 5 == 2)

    x, y, q, held = map(np.array, (inputs, targets, matrices, held))
    print(f"Training on {len(x)} calibration targets ({held.sum()} held-out)...")

    def loss(p, report=False):
        a, b = p[:192].reshape(12, 16), p[192:].reshape(16, 8)
        h = np.tanh(x @ a)
        control = np.tanh(h @ b)
        gain = 10 ** (0.4 * control)
        qg = np.einsum("nbij,nj->nbi", q, gain)
        power = np.einsum("nbi,ni->nb", qg, gain)
        err = db(power) - y
        if report:
            return float(np.mean(np.abs(err[held])))
        err[held] = 0
        norm = np.sqrt(1 + err**2)
        total = power.sum(1, keepdims=True)
        d = (10 / np.log(10)) * (err / norm) / (power + 1e-5 * total)
        d -= (d * power).sum(1, keepdims=True) / total
        grad = 2 * np.einsum("nb,nbi->ni", d, qg) * gain * (0.4 * np.log(10)) * (1 - control**2)
        gradient = np.r_[(x.T @ ((grad @ b.T) * (1 - h * h))).ravel(), (h.T @ grad).ravel()]
        return norm.sum() + 0.8 * (p @ p), gradient + 1.6 * p

    p0 = np.random.default_rng(7).normal(0, 0.2, 320)
    res = minimize(loss, p0, jac=True, method="L-BFGS-B", options={"maxiter": 400})
    before = loss(np.zeros_like(p0), True)
    after = loss(res.x, True)
    print(f"Held-out 8-band MAE (dB): {before:.3f} -> {after:.3f} ({100*(before-after)/before:.1f}% reduction)")
    return np.round(res.x, 6).tolist()


def update_performance_ts(weights):
    perf_path = Path("src/performance.ts")
    text = perf_path.read_text(encoding="utf-8")
    m = re.search(r"export const gestures = .*", text)
    if not m:
        raise ValueError("Could not find gestures export in src/performance.ts")
    out = (
        "// Gestures derived from VocalSet (CC BY 4.0); 8-band Hybrid timbre weights trained on\n"
        "// Choral Singing Dataset (Cuesta et al., CC BY 4.0). See THIRD_PARTY_NOTICES.md.\n"
        + m.group(0)
        + "\nexport const weights = "
        + json.dumps(weights)
        + "\n"
    )
    perf_path.write_text(out, encoding="utf-8")
    print("Updated src/performance.ts with 320 8-band weights.")


if __name__ == "__main__":
    zip_path = Path(sys.argv[1])
    cal_folder = Path(sys.argv[2])
    refs = extract_csd(zip_path)
    weights = train_8band(refs, cal_folder)
    update_performance_ts(weights)
