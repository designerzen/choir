// @ts-nocheck AssemblyScript, not TypeScript
/* oxlint-disable */
// The air of the choir: glottal flow and the waves in every singer's trachea, tract and nose, plus
// the hall. AssemblyScript, compiled to air.wasm. `processor.js` moves the muscles and calls this;
// it documents the model and its sources. After a change, from this directory:
//
//   npx -p assemblyscript@0.28 asc air.assembly.ts -o air.wasm -O3 --converge --noAssert \
//     --runtime stub --enable simd --initialMemory 16 --use abort=
//
// A tract is cut into pieces that sound crosses in half a sample. Waves going out (f) and back (b)
// are kept apart for even and odd pieces, so each half step reads two arrays and writes the other
// two, four joints at a time.

/** Pairs of pieces a tract can have, with room for a vector to overrun. */
const PAIRS = 36
const NOSE = 24
const F = PAIRS * 4
const G = NOSE * 4

// One singer in memory: arrays of f32, then scalars of f64.
const FE = 0
const FO = F
const BE = 2 * F
const BO = 3 * F
const R1 = 4 * F
const R2 = 5 * F
const LOSS = 6 * F
const NFE = 7 * F
const NFO = NFE + G
const NBE = NFE + 2 * G
const NBO = NFE + 3 * G
const LUNGS = NFE + 4 * G
const OUT = LUNGS + 512
const S = OUT + 128
export const scalars: i32 = S
export const size: i32 = S + 80 * 8

const C: f64 = 35000
const RHO: f64 = 0.00114
const KT: f64 = 1.1
const TRACHEA: f64 = 2.5

export const singers: i32 = 262144
/** Shared by all noses: joints, losses, then radiation of the nostrils. */
export const nose: i32 = 131072

function get(p: usize, i: i32): f64 {
	return load<f64>(p + S + (i << 3))
}
function set(p: usize, i: i32, x: f64): void {
	store<f64>(p + S + (i << 3), x)
}

/** Waves meeting in the middle of each pair, with the losses of the pair. */
function inner(p: usize, fe: i32, fo: i32, be: i32, bo: i32, r: usize, g: usize, n: i32): void {
	for (let j = 0; j < n; j += 16) {
		const x = v128.load(p + fe + j)
		const y = v128.load(p + bo + j)
		const w = f32x4.mul(v128.load(r + j), f32x4.sub(x, y))
		const loss = v128.load(g + j)
		v128.store(p + fo + j, f32x4.mul(f32x4.add(x, w), loss))
		v128.store(p + be + j, f32x4.mul(f32x4.add(y, w), loss))
	}
}
/**
 * Waves meeting between one pair and the next, with `first` entering at the near end. Every load and
 * store is of a whole aligned vector and the shift by one happens in registers, as loading across
 * two vectors just stored would stall the processor at each step.
 */
function outer(p: usize, fe: i32, fo: i32, be: i32, bo: i32, r: usize, n: i32, first: f32): void {
	let ahead = f32x4.splat(first)
	let near = v128.load(p + be)
	for (let j = 0; j < n; j += 16) {
		const far = v128.load(p + be + j + 16)
		const x = v128.load(p + fo + j)
		const y = v128.shuffle<f32>(near, far, 1, 2, 3, 4)
		const w = f32x4.mul(v128.load(r + j), f32x4.sub(x, y))
		const next = f32x4.add(x, w)
		v128.store(p + fe + j, v128.shuffle<f32>(ahead, next, 3, 4, 5, 6))
		v128.store(p + bo + j, f32x4.add(y, w))
		ahead = next
		near = far
	}
}

/** Runs one singer for n samples, at most 32, leaving their sound in the singer's `out`. */
export function sing(p: usize, from: i32, to: i32): void {
	const threshold = get(p, 0)
	let inc = get(p, 1)
	const dInc = get(p, 2)
	let amp = get(p, 3)
	const dAmp = get(p, 4)
	let leak = get(p, 5)
	const dLeak = get(p, 6)
	let src = get(p, 7)
	const dSrc = get(p, 8)
	const gap = get(p, 9)
	const mix = get(p, 10)
	const reynolds = get(p, 11)
	const entry = get(p, 12)
	const entryZ = get(p, 13)
	const noise = get(p, 14)
	const lip0 = get(p, 15)
	const lip1 = get(p, 16)
	const lip2 = get(p, 17)
	const lipGain = get(p, 18)
	const extra = get(p, 19)
	const whole = get(p, 20) > 0
	const port = get(p, 21)
	const gate = get(p, 22)
	const throatArea = get(p, 23)
	const mouthArea = get(p, 24)
	const nasal = get(p, 25) > 0
	const pairs = <i32>get(p, 26)
	const asymmetry = get(p, 27)
	const trachea = <i32>get(p, 28)
	const velum = (<i32>get(p, 29)) << 2
	const pinch = get(p, 30)
	let lipF = get(p, 32)
	let lipB = get(p, 33)
	let ap = get(p, 34)
	let apIn = get(p, 35)
	let apWait = get(p, 36)
	let lungLow = get(p, 37)
	let hiss1 = get(p, 38)
	let hiss2 = get(p, 39)
	let noseF = get(p, 40)
	let noseB = get(p, 41)
	let lungAt = <i32>get(p, 42)
	let seed = <u32>get(p, 43)
	// One perturbation per glottal cycle. Smooth the area change through
	// closure so a leaky glottis never jumps at the cycle boundary.
	let jitter = get(p, 44)
	let shimmer = get(p, 45)
	let target = get(p, 46)
	let loadRatio = get(p, 47)
	const irregularity = get(p, 31)

	const share = 2 / (throatArea + mouthArea + port)
	const last = (pairs - 1) << 2
	const span = pairs << 2
	const nosePairs = load<i32>(nose + 3 * G)
	const noseLast = (nosePairs - 1) << 2
	const noseSpan = nosePairs << 2
	const nostril0 = <f64>load<f32>(nose + 3 * G + 4)
	const nostril1 = <f64>load<f32>(nose + 3 * G + 8)
	const nostril2 = <f64>load<f32>(nose + 3 * G + 12)
	const nostrilGain = <f64>load<f32>(nose + 3 * G + 16)
	const root = (4 * KT) / (RHO * C * C)
	const jet = C / KT
	const lungZ = (RHO * C) / TRACHEA
	// Displacement and velocity (scaled by angular frequency) for
	// inferior left/right and superior left/right masses respectively.
	let x = get(p, 48),
		v = get(p, 49),
		y = get(p, 50),
		w = get(p, 51)
	let a = get(p, 52),
		b = get(p, 53),
		c = get(p, 54),
		d = get(p, 55)
	const damping = 1.2 - 0.45 * mix
	const stiffness = 3.2 + 0.8 * mix
	const relaxation = get(p, 56)
	const g0 = get(p, 57), g1 = get(p, 58), g2 = get(p, 59), g3 = get(p, 60),
		g4 = get(p, 61), g5 = get(p, 62), g6 = get(p, 63), g7 = get(p, 64)
	let f0 = get(p, 65), f1 = get(p, 66), f2 = get(p, 67), f3 = get(p, 68),
		f4 = get(p, 69), f5 = get(p, 70), f6 = get(p, 71)
	const p0 = get(p, 72), p1 = get(p, 73), p2 = get(p, 74), p3 = get(p, 75),
		p4 = get(p, 76), p5 = get(p, 77), p6 = get(p, 78)

	// Evaluate frequency at the midpoint of this short ramp. Integrating
	// a linear ramp this way preserves phase across the full slice.
	const centre = inc + 0.5 * (to - from + 1) * dInc
	const h = 6.28318530718 * centre * (1 + jitter + 0.001 * loadRatio)
	const damp = 1 / (1 + damping * h)
	const inverseThreshold = 1 / threshold
	// Energy-preserving spring step via the tangent half-angle identity.
	const t = h * (0.5 + h * h * (1.0 / 24 + (h * h) / 240))
	const sin = (2 * t) / (1 + t * t)
	const cos = 1 - t * sin
	for (let i = from; i < to; i++) {
		// First half step, inside each pair of pieces.
		inner(p, FE, FO, BE, BO, p + R1, p + LOSS, span)

		// The folds.
		inc += dInc
		const previous = x + y
		amp += dAmp
		leak += dLeak
		src += dSrc
		// The pressure excess changes the sign of the damping. Saturate
		// with mechanical energy, and couple the two sides through drag.
		const excess = Math.min(8, src * inverseThreshold - 1 - 0.08 * loadRatio)
		const gain = relaxation / Math.max(0.15, Math.min(1, Math.abs(excess)))
		const gx = 1 + gain * (excess - x * x - v * v)
		const gy = 1 + gain * (excess - y * y - w * w)
		const drag = 0.09 * h * (w - v)
		const contact = Math.min(0, 0.5 * (x + y) + gap)
		const recoil = -0.006 * h * contact
		v += drag + recoil + h * (asymmetry * x + 0.003 * (a - x))
		w += recoil - drag + h * (-asymmetry * y + 0.003 * (c - y))
		const nx = gx * (cos * x + sin * v)
		const ny = gy * (cos * y + sin * w)
		v = gx * (cos * v - sin * x)
		w = gy * (cos * w - sin * y)
		x = nx
		y = ny
		// Turbulent seeding lets phonation restart after a long breath.
		if (x * x + v * v < 0.0001 && excess > 0) v += 0.012
		if (y * y + w * w < 0.0001 && excess > 0) w += 0.012
		// Upper margins lag the lower ones. Implicit viscous damping
		// keeps both springs stable at the highest supported pitch.
		const stop = 0.04 * Math.min(0, 0.5 * (a + c) + gap)
		b = (b + h * (stiffness * (x - a) - stop)) * damp
		d = (d + h * (stiffness * (y - c) - stop)) * damp
		a += h * b
		c += h * d
		if (previous < 0 && x + y >= 0) {
			jitter = irregularity * 0.003 * (<f64>(seed & 65535) / 32768 - 1)
			target = irregularity * 0.025 * (<f64>(seed >> 16) / 32768 - 1)
		}
		shimmer += 4 * inc * (target - shimmer)
		const lower = 0.5 * (x + y)
		const upper = 0.5 * (a + c)
		// At low pressure the pliant edges meet gradually. Increased
		// adduction reduces the transition region and brightens closure.
		const energy = x * x + v * v
		const softness = 0.001 + 0.018 / (1 + 4 * energy)
		const delta = lower - upper
		const width =
			0.31 * (lower + upper - Math.sqrt(delta * delta + softness)) +
			gap * Math.sqrt(0.001 + energy)
		const area = 0.5 * (width + Math.sqrt(width * width + softness))
		const opening = amp * (1 + shimmer) * area + leak

		// The trachea ends in the lungs, 20 cm of air away, which send most of a wave back.
		const back = <f64>load<f32>(p + LUNGS + (((lungAt - trachea) & 127) << 2))
		lungLow += 0.55 * (back - lungLow)
		const below = src - 0.8 * lungLow
		const above = <f64>load<f32>(p + BE)
		const drive = below - above
		// The returning supraglottal pressure loads the fold oscillator.
		loadRatio += inc * (Math.max(-1, Math.min(1, above / (500 + Math.abs(src)))) - loadRatio)
		const q = opening / entry
		let flow = opening * jet * (Math.sqrt(q * q + root * Math.abs(drive)) - q)
		if (drive < 0) flow = -flow
		// Fast air through the slit turns turbulent, so the hiss pulses with the voice.
		const re = Math.abs(flow) * reynolds
		seed ^= seed << 13
		seed ^= seed >> 17
		seed ^= seed << 5
		hiss1 += 0.3 * (<f64>(<i32>seed) * 4.656612873077393e-10 - hiss1)
		hiss2 += 0.045 * (hiss1 - hiss2)
		if (re > 1200) {
			// Turbulence can take no more than a share of the flow that feeds it.
			const most = 0.1 * Math.abs(flow)
			const gust = noise * (re * re - 1.44e6) * (hiss1 - hiss2)
			flow += Math.max(-most, Math.min(most, gust))
		}
		store<f32>(p + LUNGS + (lungAt << 2), <f32>(below - lungZ * flow))
		lungAt = (lungAt + 1) & 127

		// Second half step, between pairs, then the two ends.
		outer(p, FE, FO, BE, BO, p + R2, span, <f32>(above + entryZ * flow))
		const outgoing = <f64>load<f32>(p + FO + last)
		const reflected = lip0 * outgoing + lip1 * lipF - lip2 * lipB
		lipF = outgoing
		lipB = reflected
		let sound = (outgoing + reflected) * lipGain
		// The last fraction of the tract's length is a delay on the way back.
		const waited = whole ? apWait : reflected
		apWait = reflected
		ap = extra * (waited - ap) + apIn
		apIn = waited
		store<f32>(p + BO + last, <f32>ap)

		if (nasal) {
			// Behind the velum throat, mouth and nose meet at one pressure.
			const throat = <f64>load<f32>(p + FO + velum - 4)
			const mouth = <f64>load<f32>(p + BE + velum)
			// The first joint of the nose is the velum itself, which opens and shuts.
			const nx = <f64>load<f32>(p + NFE)
			const ny = <f64>load<f32>(p + NBO)
			const w = gate * (nx - ny)
			inner(p, NFE, NFO, NBE, NBO, nose, nose + 2 * G, noseSpan)
			store<f32>(p + NFO, <f32>((nx + w) * pinch))
			const nb = (ny + w) * pinch
			store<f32>(p + NBE, <f32>nb)
			const meet = share * (throatArea * throat + mouthArea * mouth + port * nb)
			store<f32>(p + BO + velum - 4, <f32>(meet - throat))
			store<f32>(p + FE + velum, <f32>(meet - mouth))
			outer(p, NFE, NFO, NBE, NBO, nose + G, noseSpan, <f32>(meet - nb))
			const a = <f64>load<f32>(p + NFO + noseLast)
			const b = nostril0 * a + nostril1 * noseF - nostril2 * noseB
			noseF = a
			noseB = b
			store<f32>(p + NBO + noseLast, <f32>b)
			sound += (a + b) * nostrilGain
		}
		// Complementary 8-band crossover sums exactly to the unmodified signal at unity.
		f0 += p0 * (sound - f0)
		f1 += p1 * (sound - f1)
		f2 += p2 * (sound - f2)
		f3 += p3 * (sound - f3)
		f4 += p4 * (sound - f4)
		f5 += p5 * (sound - f5)
		f6 += p6 * (sound - f6)
		sound = g0 * f0 + g1 * (f1 - f0) + g2 * (f2 - f1) + g3 * (f3 - f2)
			+ g4 * (f4 - f3) + g5 * (f5 - f4) + g6 * (f6 - f5) + g7 * (sound - f6)
		store<f32>(p + OUT + (i << 2), <f32>sound)
	}

	set(p, 48, x)
	set(p, 49, v)
	set(p, 50, y)
	set(p, 51, w)
	set(p, 52, a)
	set(p, 53, b)
	set(p, 54, c)
	set(p, 55, d)
	set(p, 65, f0)
	set(p, 66, f1)
	set(p, 67, f2)
	set(p, 68, f3)
	set(p, 69, f4)
	set(p, 70, f5)
	set(p, 71, f6)
	set(p, 1, inc)
	set(p, 3, amp)
	set(p, 5, leak)
	set(p, 7, src)
	set(p, 32, lipF)
	set(p, 33, lipB)
	set(p, 34, ap)
	set(p, 35, apIn)
	set(p, 36, apWait)
	set(p, 37, lungLow)
	set(p, 38, hiss1)
	set(p, 39, hiss2)
	set(p, 40, noseF)
	set(p, 41, noseB)
	set(p, 42, lungAt)
	set(p, 43, seed)
	set(p, 44, jitter)
	set(p, 45, shimmer)
	set(p, 46, target)
	set(p, 47, loadRatio)
}

/** The stage: one ring of f32 per ear that singers sing into, each at their own distance. */
export const stage: i32 = 135168
const RING: i32 = 2048
export function place(p: usize, ear: i32, at: i32, gain: f32, slope: f32, n: i32): void {
	const ring: usize = stage + ear * RING * 4
	// Mix four samples at once. A reflected path can wrap anywhere,
	// so split at the ring boundary before doing unaligned vector IO.
	let i = 0
	while (i < n) {
		const start = (at + i) & (RING - 1)
		const end = i + min<i32>(n - i, RING - start)
		let k = ring + (start << 2)
		let ramp = f32x4.add(f32x4.splat(gain), f32x4.mul(f32x4.splat(slope), f32x4(0, 1, 2, 3)))
		const step = f32x4.splat(4 * slope)
		for (; i + 4 <= end; i += 4) {
			const samples = v128.load(p + OUT + (i << 2))
			v128.store(k, f32x4.add(v128.load(k), f32x4.mul(samples, ramp)))
			ramp = f32x4.add(ramp, step)
			k += 16
		}
		gain = f32x4.extract_lane(ramp, 0)
		for (; i < end; i++) {
			store<f32>(k, load<f32>(k) + load<f32>(p + OUT + (i << 2)) * gain)
			gain += slope
			k += 4
		}
	}
}

/** Two buses of 32 f32 that leave the hall. */
export const bus: i32 = stage + 2 * RING * 4
// The hall: twelve lines, each up to 8192 f32, after the singers.
const LINES: usize = singers + 48 * 4096
/** Per line: length, position (i32), low-passed and kept share (f32). */
export const lines: i32 = bus + 256

function diffuse(k: i32, x: f32): f32 {
	const d: usize = lines + (k << 4)
	const at = load<i32>(d, 4)
	const cell = LINES + (k << 15) + (at << 2)
	const held = load<f32>(cell)
	const y = held - <f32>0.62 * x
	store<f32>(cell, x + <f32>0.62 * y)
	store<i32>(d, at + 1 == load<i32>(d) ? 0 : at + 1, 4)
	return y
}

/** Takes n samples off the stage into the buses and lets them ring in the hall. */
export function hall(at: i32, n: i32, amount: f32): void {
	const taps: usize = lines + 256
	for (let i = 0; i < n; i++) {
		const l: usize = stage + (((at + i) & (RING - 1)) << 2)
		const r: usize = l + RING * 4
		let left = load<f32>(l)
		let right = load<f32>(r)
		store<f32>(l, 0)
		store<f32>(r, 0)
		// A tiny offset keeps the dying tail out of slow subnormal numbers.
		const inL = diffuse(9, diffuse(8, left + <f32>1e-15))
		const inR = diffuse(11, diffuse(10, right - <f32>1e-15))
		let sum: f32 = 0
		for (let k = 0; k < 8; k++) {
			const d: usize = lines + (k << 4)
			// Air and plaster take the top first.
			const held = load<f32>(LINES + (k << 15) + (load<i32>(d, 4) << 2))
			const low = load<f32>(d, 8) + <f32>0.42 * (held - load<f32>(d, 8))
			store<f32>(d, low, 8)
			const tap = low * load<f32>(d, 12)
			store<f32>(taps + (k << 2), tap)
			sum += tap
		}
		sum *= 0.25
		for (let k = 0; k < 8; k++) {
			const d: usize = lines + (k << 4)
			const at = load<i32>(d, 4)
			const tap = load<f32>(taps + (k << 2))
			store<f32>(LINES + (k << 15) + (at << 2), tap - sum + <f32>0.35 * (k & 1 ? inR : inL))
			store<i32>(d, at + 1 == load<i32>(d) ? 0 : at + 1, 4)
			const wet = amount * (k & 2 ? -tap : tap)
			if (k & 1) right += wet
			else left += wet
		}
		store<f32>(bus + (i << 2), left)
		store<f32>(bus + 128 + (i << 2), right)
	}
}

/** Zeroes the stage ring and hall delay lines once the room has gone silent. */
export function clearHall(): void {
	memory.fill(stage, 0, 2 * RING * 4)
	memory.fill(LINES, 0, 12 * 32768)
	for (let k = 0; k < 12; k++) {
		const d: usize = lines + (k << 4)
		store<i32>(d, 0, 4)
		store<f32>(d, 0, 8)
	}
}