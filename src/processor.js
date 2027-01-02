// A choir of simulated singers. Nothing is sampled: every singer has lungs, a trachea, two vocal
// folds, a mouth and throat, and a nose, and the sound is the air that leaves the lips.
//
//   lungs ─ trachea ─┤folds├─ throat ─┬─ mouth ─ lips ─┐
//                                     └─ nose ─────────┴─ place on stage ─ room
//
// Units are CGS (cm, g, s, dyn/cm²), as in the papers the model follows:
//  [1] Titze 2008, JASA 123:2733. Flow through the glottis, loaded by the air on both sides (eq. 5-6).
//  [2] Titze 1984, JASA 75:570. Glottal area from the paths of the folds' lower and upper edges.
//  [3] Story 2008, JASA 123:327. Areas of the vocal tract from MRI (see voices.ts).
//  [4] Story 2013, Comput Speech Lang 27:989. Wave-reflection tract and turbulence past a critical Re.
//  [5] Hanna, Smith & Wolfe 2016, JASA 139:2924. Wall losses near 5 times those of a rigid tube.
//  [6] Flanagan 1972, Speech Analysis Synthesis and Perception. Radiation load of the lips.
//  [7] Titze 1992, JASA 91:2926. Threshold pressure of the voice against pitch.
//  [8] Dang, Honda & Suzuki 1994, JASA 96:2088. Areas of the nasal tract from MRI.
//  [9] Henrich, Smith & Wolfe 2011, JASA 129:1024. Singers raise the first resonance to the pitch.
// [10] Ternström 2003, Acta Acust 89:3 and Jers & Ternström 2005, TMH-QPSR 47. Scatter within a choir.
//
// The waves themselves run in air.wasm (source: air.assembly.ts); this file is everything slower.
// Self-contained so AudioBus can register the same processor in live and offline contexts.
export default function registerChoirProcessor(config) {
	const tau = 2 * Math.PI
	/** Samples between two movements of the muscles; air.wasm takes no more at once. */
	const CHUNK = 32
	/** Samples per step of lips, tongue and velum while they move. */
	const SLICE = 4
	// Preserve the same tract resolution in live and offline contexts.
	const up = sampleRate >= 176000 ? 4 : sampleRate >= 88000 ? 2 : 1
	const rate = sampleRate / up
	const RHO = 0.00114
	const C = 35000
	const NU = 0.17
	const RC = RHO * C
	/** Length of the piece of tract a wave crosses in half a sample. */
	const PIECE = C / (2 * rate)
	const TRACHEA = 2.5
	/** 6 kPa, about the most a singer's lungs will give. */
	const MOST = 6e4
	const SECTIONS = 60
	const NASAL = 40
	const PEOPLE = 16
	const MAX_SINGERS = 48
	const { voices, nose, vowels: VOWELS } = config
	/** Pairs of pieces a tract, and a nose, may have in air.wasm. */
	const PAIRS = 36
	const NOSE_PAIRS = 24
	/** Where air.wasm keeps a singer's scalars. One that glides has its step in the next place. */
	const SCALAR = {
		threshold: 0,
		inc: 1,
		amp: 3,
		leak: 5,
		src: 7,
		gap: 9,
		head: 10,
		reynolds: 11,
		entry: 12,
		entryZ: 13,
		noise: 14,
		lip: 15,
		lipGain: 18,
		extra: 19,
		whole: 20,
		port: 21,
		gate: 22,
		throatArea: 23,
		mouthArea: 24,
		nasal: 25,
		pairs: 26,
		asymmetry: 27,
		trachea: 28,
		velum: 29,
		pinch: 30,
		irregularity: 31
	}
	const POINTS = voices[0].diameters[0].length
	/** Loudness of the lips' pressure on the output, for a comfortable six singers at 0.2. */
	const LEVEL = 2.2e-5
	/** Clear below 0.7; a full choir at full strength leans on the ceiling instead of clipping. */
	const soft = (x) => {
		const a = Math.abs(x)
		return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3))
	}
	const clamp = (x, low, high) => (x < low ? low : x > high ? high : x)
	const decay = (seconds, step = 1 / rate) => 1 - Math.exp(-step / Math.max(1e-4, seconds))

	let seed = config.seed >>> 0 || 1
	const random = () => {
		seed ^= seed << 13
		seed ^= seed >>> 17
		seed ^= seed << 5
		return (seed | 0) / 2147483648
	}
	/** Roughly normal, unit standard deviation, never beyond 3. */
	const normal = () => random() + random() + random()

	/** Coefficients of a radiating opening [6]: a piston in a baffle, seen from inside the tube. */
	function radiation(area, to) {
		const k = (2 * rate * 8 * Math.sqrt(area / Math.PI)) / (3 * Math.PI * C)
		const r = 128 / (9 * Math.PI * Math.PI)
		const scale = 1 / (k * (r + 1) + r)
		to[0] = (k * (r - 1) - r) * scale
		to[1] = (-k * (r - 1) - r) * scale
		to[2] = (r - k * (r + 1)) * scale
	}
	// Viscous and thermal loss over two pieces of tube at 1 kHz, 5 times a rigid pipe's [5].
	const LOSS_K = 5 * 2.96e-5 * Math.sqrt(1000 * Math.PI) * 2 * PIECE
	const loss = (area) => 1 - Math.min(0.25, LOSS_K / Math.sqrt(area))

	const noseLength = clamp(2 * Math.round(nose.length / PIECE / 2), 4, NASAL)
	const noseAreas = Float64Array.from({ length: noseLength }, (_, i) => {
		const x = ((i + 0.5) / noseLength) * (nose.areas.length - 1)
		const j = Math.floor(x)
		return nose.areas[j] + (x - j) * (nose.areas[j + 1] - nose.areas[j])
	})
	/** The nose's joints (inside pairs, then between them), losses and nostrils, as air.wasm reads them. */
	function noseTable(buffer, at) {
		const table = new Float32Array(buffer, at, 3 * NOSE_PAIRS + 5)
		for (let i = 0; i < noseLength - 1; i++) {
			table[(i & 1) * NOSE_PAIRS + (i >> 1)] =
				(noseAreas[i] - noseAreas[i + 1]) / (noseAreas[i] + noseAreas[i + 1])
		}
		for (let i = 0; i < noseLength; i += 2) {
			// A pair of narrow folded slits has far more wall to lose sound to than a pipe.
			table[2 * NOSE_PAIRS + i / 2] = 1 - 3.2 * (1 - loss(noseAreas[i]))
		}
		const last = noseAreas[noseLength - 1]
		new Int32Array(buffer, at + 12 * NOSE_PAIRS, 1)[0] = noseLength / 2
		const nostril = [0, 0, 0]
		radiation(last, nostril)
		table.set([...nostril, Math.sqrt(last / Math.PI)], 3 * NOSE_PAIRS + 1)
	}

	/** A smoothed random walk with unit deviation, for what a body does not hold still. */
	class Drift {
		constructor(seconds) {
			this.a = Math.exp(-CHUNK / rate / seconds)
			this.b = 1 - Math.exp((-3 * CHUNK) / rate / seconds)
			this.k = Math.sqrt(1 - this.a * this.a)
			this.x = this.y = normal()
		}
		step() {
			this.x = this.x * this.a + this.k * normal()
			this.y += this.b * (this.x - this.y)
			return this.y * 1.15
		}
	}

	/** Who sings: body, habits and seat stay the same whenever this person sings. */
	function person(type, index) {
		const voice = voices[type]
		const profile = config.profiles[type][index % config.profiles[type].length]
		const bend = Array.from({ length: 4 }, () => 0.035 * normal())
		// Four rows on an arc, sections side by side: sopranos, tenors, basses, altos.
		const block = [-0.75, 0.75, -0.25, 0.25][type]
		const x = block + 0.21 * random()
		const row = index % 4
		const metres = [x * 4.2, 3.2 + row * 0.9 - 0.8 * x * x]
		return {
			type,
			voice,
			profile,
			gesture: config.gestures?.[4 * type + (index % 4)],
			leader: index % 4 === 0,
			bit: 1 << index,
			length: (0.45 * voice.length + 0.55 * profile.length) * (1 + 0.016 * normal()),
			bend,
			tuning: normal(),
			vibratoRate: 5.4 + 0.45 * normal() * 0.8 + (type < 2 ? 0.15 : -0.1),
			vibratoDepth: Math.max(0.3, 1 + 0.35 * normal()),
			strength: 0.1 * normal(),
			adduction: 0.05 * normal(),
			vowel: 0.09 * normal(),
			prompt: random() * 0.5 + 0.5,
			metres
		}
	}
	const people = voices.map((_, type) =>
		Array.from({ length: PEOPLE }, (_, index) => person(type, index))
	)

	// Build immutable anatomy and room paths once, before audio starts.
	for (const section of people) {
		for (const who of section) {
			const { voice, bend } = who
			who.stage = [{}, {}]
			who.shape = new Float64Array((VOWELS + 1) * SECTIONS)
			const pieces = who.length / PIECE
			const n = clamp(2 * Math.floor((pieces - 0.5) / 2), 8, SECTIONS)
			who.n = n
			// What is left of the length is a fraction of a sample, held back on the way from the lips.
			const extra = clamp(pieces - n, 0.5, 2.5)
			const whole = extra >= 1.5 ? 1 : 0
			const part = extra - whole
			const v = (who.geometry = new Float64Array(30))
			v[SCALAR.extra] = (1 - part) / (1 + part)
			v[SCALAR.whole] = whole
			v[SCALAR.pairs] = n / 2
			v[SCALAR.trachea] = Math.min(126, Math.round((2 * nose.trachea * rate) / C))
			for (let vowel = 0; vowel <= VOWELS; vowel++) {
				const from = voice.diameters[vowel]
				const modes = who.profile.modes[vowel === VOWELS ? 2 : vowel]
				for (let i = 0; i < n; i++) {
					const at = (i + 0.5) / pieces
					const x = clamp(at * POINTS - 0.5, 0, POINTS - 1.001)
					const j = Math.floor(x)
					let warp = 1
					for (let k = 0; k < bend.length; k++) {
						warp += bend[k] * Math.cos(Math.PI * (k + 1) * at)
					}
					// Retain the measured singer's resonances, with shrinkage towards
					// the section mean to limit errors from sparse sung harmonics.
					let delta = 0
					for (let k = 0; k < modes.length; k++) {
						delta += modes[k] * Math.cos(Math.PI * (k + 1) * at)
					}
					warp *= Math.exp(clamp(0.00055 * delta, -0.28, 0.28))
					who.shape[vowel * SECTIONS + i] =
						(from[j] + (x - j) * (from[j + 1] - from[j])) * warp
				}
			}
			who.velumAt = 2 * Math.round((nose.velum * pieces) / 2)
			who.tongueAt = Math.round(0.87 * pieces)
			v[SCALAR.velum] = who.velumAt / 2
			const [x, y] = who.metres
			for (const [side, ear] of [-0.09, 0.09].entries()) {
				const far = Math.hypot(x - ear, y)
				const angle = Math.atan2(x, y)
				// Image sources across the side walls and the wall behind the choir.
				const wall = Math.hypot(ear - (ear < 0 ? -11 : 11) + x, y)
				const rear = Math.hypot(ear - x, 15 - y)
				who.stage[side].echoes = [wall, rear].map((distance) => ({
					line: Math.min(2048 - CHUNK, Math.round(((distance - 2) / 350) * rate)),
					level: (0.5 * far) / distance
				}))
				who.stage[side].line = Math.round(((far - 2) / 350) * rate)
				// The head shades the far ear; distance weakens the direct sound.
				who.stage[side].level =
					(3.6 / far) * (1 + (side ? 1 : -1) * 0.42 * Math.sin(angle * 1.4))
			}
		}
	}

	class Singer {
		constructor(air, index) {
			this.at = air.singers.value + index * 4096
			const { buffer } = air.memory
			this.waves = new Float32Array(buffer, this.at, air.scalars.value / 4)
			this.joints = this.waves.subarray(4 * PAIRS, 6 * PAIRS)
			this.losses = this.waves.subarray(6 * PAIRS, 7 * PAIRS)
			this.v = new Float64Array(buffer, this.at + air.scalars.value, 72)
			this.v[43] = ((random() * 2147483647) | 1) >>> 0
			this.area = new Float64Array(SECTIONS + 2)
			this.open = new Float64Array(SECTIONS)
			this.lip = [0, 0, 0]
			this.slow = new Drift(1.1)
			this.flutter = new Drift(0.05)
			this.vibratoDrift = new Drift(0.7)
			this.rateDrift = new Drift(0.5)
			this.press = new Drift(0.3)
			this.mouth = new Drift(0.45)
			this.bands = new Float64Array(5)
			this.active = false
			this.speaking = true
			this.fade = 1
		}
		/** Prepares a person's body: their tract at each vowel, cut into pieces of the waveguide. */
		embody(who) {
			if (this.who === who) {
				this.silence()
				return
			}
			this.who = who
			const { geometry, n, shape, stage, velumAt, tongueAt } = who
			this.n = n
			this.shape = shape
			this.stage = stage
			this.velumAt = velumAt
			this.tongueAt = tongueAt
			this.v[SCALAR.extra] = geometry[SCALAR.extra]
			this.v[SCALAR.whole] = geometry[SCALAR.whole]
			this.v[SCALAR.pairs] = geometry[SCALAR.pairs]
			this.v[SCALAR.trachea] = geometry[SCALAR.trachea]
			this.v[SCALAR.velum] = geometry[SCALAR.velum]
			this.silence()
		}
		silence() {
			this.waves.fill(0)
			for (const k of [SCALAR.inc, SCALAR.amp, SCALAR.leak, SCALAR.src]) {
				this.v[k] = 0
			}
			// What the waves left behind in the lips, lungs, breath and nostrils.
			this.v.fill(0, 32, 43)
			this.v.fill(0, 44)
			this.v[56] = 115 / rate
			this.v.fill(1, 57, 62)
			this.v[66] = 1 - Math.exp((-tau * 700) / rate)
			this.v[67] = 1 - Math.exp((-tau * 1400) / rate)
			this.v[68] = 1 - Math.exp((-tau * 2400) / rate)
			this.v[69] = 1 - Math.exp((-tau * 4000) / rate)
			this.eqAge = 1
			this.wasHybrid = false
			this.velum = this.velumPull = 0
			this.port = 1e-4
			this.nasalLeft = 0
			this.shapeAge = 99
			this.dirty = true
			this.lastRing = -1
			this.lastJaw = -1
		}
		/** Ear-balanced target gain for a voice at the given vowel, pitch and hum. */
		earBalance(vowel, pitch, hum) {
			const { levels, lowest } = this.who.voice
			const v = clamp(vowel, 0, VOWELS - 1.001)
			const vi = Math.floor(v)
			const vf = v - vi
			const rowA = levels[vi]
			const rowB = levels[vi + 1]
			const step = clamp((pitch - lowest) / 3, 0, rowA.length - 1.001)
			const lo = Math.floor(step)
			const pf = step - lo
			const a = rowA[lo] + pf * (rowA[lo + 1] - rowA[lo])
			const b = rowB[lo] + pf * (rowB[lo + 1] - rowB[lo])
			const level = a + vf * (b - a)
			return 10 ** ((4 * hum - 0.9 * level) / 20)
		}
		// Residual network fitted to VocalSet. Interpolate the one-hot
		// vowel inputs, then infer five gains at the slower muscle rate.
		colour(mode, dt, effort) {
			this.eqAge += dt
			if (this.eqAge < 0.012) return
			const step = decay(0.04, this.eqAge)
			this.eqAge = 0
			this.wasHybrid = mode === "Hybrid"
			const w = config.weights
			const gains = this.bands
			gains.fill(0)
			if (mode === "Hybrid" && w) {
				const vowel = clamp(this.vowel, 0, 3.9999)
				const i = Math.floor(vowel)
				const pitch = clamp((this.pitch - 60) / 18, -1, 1)
				const dynamic = clamp((effort - 0.7) / 0.3, -1, 1)
				for (let k = 0; k < 16; k++) {
					const j = (4 + i) * 16 + k
					const h = Math.tanh(
						w[this.who.type * 16 + k] +
							w[j] +
							(vowel - i) * (w[j + 16] - w[j]) +
							pitch * w[144 + k] +
							dynamic * w[160 + k] +
							w[176 + k]
					)
					for (let b = 0; b < 5; b++) gains[b] += h * w[192 + 5 * k + b]
				}
			}
			for (let b = 0; b < 5; b++) {
				const gain = 10 ** (0.4 * Math.tanh(gains[b]))
				this.v[57 + b] += (gain - this.v[57 + b]) * step
				if (Math.abs(this.v[57 + b] - gain) < 1e-5) this.v[57 + b] = gain
				else this.wasHybrid = true
			}
		}
		start(who, note, delay, s) {
			this.embody(who)
			this.note = note
			this.active = true
			this.speaking = true
			this.held = true
			this.fade = 1
			this.kill = false
			this.wait = delay
			this.age = this.noteAge = 0
			this.releaseAge = 0
			this.pressure = 0
			this.v[SCALAR.asymmetry] = clamp(who.tuning * 0.002, -0.005, 0.005)
			this.reserve = 4 + 6 * who.prompt
			this.draw = 0
			this.inhale = 0
			this.correction = this.offset = 0
			this.power = note.velocity
			const angle = random() * Math.PI
			this.v[48] = this.v[50] = 0.012 * Math.sin(angle)
			this.v[49] = this.v[51] = 0.012 * Math.cos(angle)
			this.vibrato = random() * Math.PI
			this.traceTime = (1 + this.vibrato / Math.PI) * 16
			this.take = Math.floor((0.5 + 0.5 * angle / Math.PI) * (who.gesture?.bank.length ?? 1))
			this.previousTake = this.take
			this.travel = 0
			this.fatigue = 0
			// Some singers start sharp, others scoop into the pitch.
			this.pitch = note.number - s.scatter * (0.11 + 0.18 * who.tuning + 0.14 * random())
			this.speed = 0
			this.miss = 0.13 * normal()
			const initial = note.syllable?.onset ?? s.onset
			this.vowel =
				initial === "Y" ? 4 : initial === "W" ? 0 : (note.syllable?.from ?? s.vowel)
			this.hum = s.hum
			this.lateral = 0
			this.articulate(s, 1)
			this.consonant = this.pull = this.closing
			this.jaw = 0
			this.balance = this.earBalance(this.vowel, note.number, this.hum)
			this.loudness = undefined
			this.v[SCALAR.inc] = 0
			this.shapeAge = 99
			this.dirty = true
			if (this.consonant || s.hum > 0.4) {
				this.velum = this.velumPull = 1
				this.port = nose.port
			}
		}
		articulate(s, emphasis) {
			this.onset = this.note.syllable?.onset ?? s.onset
			this.closing = this.onset === "M" || this.onset === "N" ? emphasis : 0
			this.emphasis = emphasis
		}
		/** Carries on to another note in the same breath. */
		slur(note, delay, s) {
			this.travel = Math.abs(this.pitch - note.number) > 2.6 ? 1 : 0
			this.note = note
			this.held = true
			this.wait = delay
			this.noteAge = 0
			this.releaseAge = 0
			this.miss = 0.13 * normal()
			// Inside a phrase a consonant only leans on the line.
			this.articulate(s, 0.85)
			this.speaking = true
		}
		release(delay) {
			if (this.held) {
				this.held = false
				this.wait = delay
			}
		}
		/** Muscles: once per chunk, moves the body towards what the note and the conductor want. */
		move(s, c, n) {
			const dt = n / rate
			const { who, note } = this
			const { voice } = who
			this.wait -= dt
			const ready = this.wait <= 0
			const singing = this.held || !ready
			const scatter = s.scatter
			const learned = s.mode === "Organic" || s.mode === "Hybrid" ? who.gesture : null
			let pulse = 0,
				intensity = 0,
				colour = 0
			if (learned) {
				// Carry all three controls together. Blend the outgoing seven
				// frames into a different take without restarting on slurs.
				const bank = learned.bank
				this.traceTime +=
					((dt * 44100) / 1024) *
					s.vibratoRate *
					(who.vibratoRate / bank[this.take].rate) *
					(1 + 0.05 * this.rateDrift.y)
				if (this.traceTime >= 40) {
					this.traceTime -= 40
					this.previousTake = this.take
					const skip = 1 + Math.floor((0.5 + 0.5 * random()) * (bank.length - 1))
					this.take = (this.take + skip) % bank.length
				}
				const pos = this.traceTime
				const i = Math.floor(pos)
				const f = pos - i
				const u = Math.min(1, pos / 7)
				const blend = 1 - u * u * (3 - 2 * u)
				for (let k = 0; k < 3; k++) {
					const row = bank[this.take].traces[k]
					let z = row[i] + f * (row[i + 1] - row[i])
					if (i < 7 && this.previousTake !== this.take) {
						const tail = bank[this.previousTake].traces[k]
						const end = tail[i + 40] + f * (tail[i + 41] - tail[i + 40])
						z += (end - z) * blend
					}
					if (k === 0) pulse = z / 40
					if (k === 1) intensity = z / 40
					if (k === 2) colour = z / 40
				}
			}
			this.fatigue +=
				((this.inhale ? 0 : 1) - this.fatigue) * decay(this.inhale ? 0.09 : 8, dt)
			// Follow the unison centre slowly. Exclude vibrato and pitch bends.
			const centre = note.count > 1 ? note.sum / note.weight : this.offset
			const listen = who.leader ? 0.15 : 0.42
			const harmony = (note.harmony ?? 0) * Math.min(1, scatter) * 0.48
			this.correction +=
				(listen * (centre - this.offset) + (1 - listen) * harmony - this.correction) *
				decay(0.19 + 0.19 * who.prompt, dt)
			const gesture = ready
				? this.emphasis * (1 - clamp((this.noteAge - 0.035) / 0.11, 0, 1))
				: 0

			// Pitch is a mass on a spring: it overshoots a little, as throats do.
			const speedFactor = learned ? 0.066 / learned.travel[this.travel] : 1
			const stiff =
				(this.age < 0.25 ? 26 : 34 * s.glide) * speedFactor * (0.87 + 0.26 * who.prompt)
			if (ready) {
				const pull = stiff * stiff * (note.number - this.pitch) - 1.5 * stiff * this.speed
				this.speed += pull * dt
				this.pitch += this.speed * dt
				this.age += dt
				this.noteAge += dt
			}
			const flutter = this.flutter.step()
			const slow = this.slow.step()
			const press = this.press.step()
			this.vibrato +=
				tau * who.vibratoRate * s.vibratoRate * (1 + 0.05 * this.rateDrift.step()) * dt
			const bloom = clamp(
				(this.age - 0.055 - 0.18 * who.prompt) / (0.29 + 0.34 * who.prompt),
				0,
				1
			)
			const depth =
				(s.vibrato + 0.7 * c.mod) *
				who.vibratoDepth *
				bloom *
				Math.max(0.1, 1 + 0.25 * this.vibratoDrift.step())
			// Measured edges run inward from the first/last voiced frame.
			// Taper into the sustained sound and keep live releases causal.
			let inflection = 0
			let shading = 0
			if (learned && ready) {
				for (let side = 0; side < 2; side++) {
					const age = side === 0
						? this.age
						: singing
							? 0.22 - 0.15 * (note.prepare ?? 0)
							: 0.07 * Math.max(0, 1 - this.releaseAge / s.release)
					const frame = age * (44100 / 512)
					if (frame >= 19) continue
					const j = Math.floor(frame)
					const f = frame - j
					const weight = 1 - frame / 19
					const pitch = learned.edges[side][0]
					const level = learned.edges[side][1]
					inflection += weight * (pitch[j] + f * (pitch[j + 1] - pitch[j]))
					shading += weight * (level[j] + f * (level[j + 1] - level[j]))
				}
			}
			const transition = learned ? Math.min(1, Math.abs(this.speed) / 35) : 0
			const wave =
				(learned ? 0.16 * Math.sin(this.vibrato) + 0.63 * pulse : Math.sin(this.vibrato)) *
				depth
			this.offset = scatter * (0.1 * who.tuning + 0.07 * slow)
			const semitones =
				this.pitch +
				c.bend +
				s.tune +
				wave * (1 - 0.55 * transition) +
				Math.min(1, scatter) * 0.006 * inflection +
				this.offset +
				this.correction +
				scatter * (this.miss * Math.exp(-this.noteAge / 0.35) + 0.03 * flutter)
			const hz = clamp(440 * 2 ** ((semitones - 69) / 12), 30, rate * 0.12)

			// Breath. Pressure is counted in thresholds of this pitch [7]: 1 is the brink of sound.
			const relative = Math.min(4.5, hz / voice.speaking)
			const threshold = 1e4 * (0.14 + 0.06 * relative * relative)
			this.power += (note.velocity - this.power) * decay(0.08, dt)
			const swell =
				c.expression *
				c.breath *
				(1 +
					scatter *
						(0.028 * intensity +
							0.012 * clamp(shading, -15, 5) -
							0.065 * transition -
							0.025 * this.fatigue -
							0.08 * (note.prepare ?? 0) +
							(note.count > 1 ? 0.045 * note.swell : 0)))
			const effort =
				clamp(
					this.power + 0.5 * Math.max(c.pressure, note.pressure) + scatter * who.strength,
					0.02,
					1.15
				) * swell
			// A rest belongs to one singer at a time on a held unison. A solo
			// never disappears, even if the key is held indefinitely.
			if (ready && singing && note.count > 1 && scatter > 0) {
				this.reserve -= dt * (0.45 + 0.8 * effort)
				if (this.reserve <= 0 && note.rest <= 0) {
					this.inhale = 0.26 + 0.1 * who.prompt
					note.rest = this.inhale + 0.25
					this.reserve = 7 + 4 * who.prompt
				}
			}
			this.inhale = Math.max(0, this.inhale - dt)
			const breathing = this.inhale > 0 && note.count > 1 && this.held
			// Open the folds and draw air inward after phonation has stopped.
			// Smooth both edges before returning to positive pressure.
			const intake = breathing && this.pressure < 0.3 && this.inhale > 0.045
			this.draw += ((intake ? 1 : 0) - this.draw) * decay(0.012, dt)
			// Scatter delays a change of target. Keep supporting the previous
			// sound during the wait, including a delayed key release.
			const wanted = !ready
				? this.pressure
				: singing && !breathing
					? 1 + s.support * (0.08 + 4 * effort ** 1.9)
					: 0
			const speed = singing
				? s.attack * (0.75 + 0.5 * who.prompt)
				: s.release * (0.75 + 0.5 * who.prompt) * (1 + scatter * 0.009 * clamp(shading, -15, 5))
			const breathe = decay(breathing ? 0.043 : speed / 2.2, dt)
			this.pressure += (wanted - this.pressure) * breathe
			if (!singing) {
				this.releaseAge += dt
			}
			const over = Math.max(0, this.pressure - 1)
			const lungs = Math.min(MOST, this.pressure * threshold * (1 + 0.03 * scatter * press))
			// Amplitude of the folds grows as the root of the pressure beyond threshold.
			const fold = voice.fold * (1 + 0.12 * Math.log2(Math.max(0.5, relative)))
			const aspirate = this.onset === "H" ? gesture : 0
			const amplitude = 0.05 * voice.fold * (1 - 0.9 * aspirate)
			// Low notes use the whole depth of the folds; high ones only their edges.
			const chest = clamp(1 - (semitones - voice.passage - 1.4 * who.tuning) / 7, 0, 1)
			const head = 1 - chest
			const gap = clamp(
				voice.gap +
					0.28 * s.breathiness +
					0.16 * head -
					0.13 * Math.min(1.4, over / 2) +
					who.adduction -
					0.025 * colour * scatter +
					0.9 * Math.exp(-this.age / 0.03) +
					(singing ? 0 : 0.7 * Math.min(1, this.releaseAge / Math.max(0.05, s.release))),
				-0.6,
				1
			)
			const { v } = this
			const glide = (k, to) => {
				v[k + 1] = (to - v[k]) / n
			}
			v[SCALAR.irregularity] = scatter * (0.6 + 0.8 * who.prompt)
			v[SCALAR.threshold] = threshold * 0.9
			v[SCALAR.gap] = gap
			v[SCALAR.head] = head
			glide(SCALAR.amp, 2 * fold * amplitude)
			// A chink at the back that never closes, wider in a breathy voice.
			glide(
				SCALAR.leak,
				(0.004 + 0.014 * s.breathiness + 0.035 * aspirate + 0.085 * this.draw) * fold
			)
			// Half the pressure of the lungs travels as a wave, topped up for what the lungs absorb.
			glide(SCALAR.src, 0.5 * lungs * 1.8 - 650 * this.draw)
			v[SCALAR.inc] ||= hz / rate
			glide(SCALAR.inc, hz / rate)
			v[SCALAR.reynolds] = 2 / (fold * NU)
			v[SCALAR.noise] = 2.2e-6 * (0.4 + 1.2 * s.breathiness) * voice.fold ** 2.6
			this.hz = hz

			// The mouth.
			const seconds = this.age > 0.1 ? 0.09 : 0.05
			const syllable = note.syllable
			const progress = clamp((this.noteAge - 0.12) / (0.28 + 0.15 * who.prompt), 0, 1)
			const nucleus = syllable
				? syllable.from + (syllable.to - syllable.from) * progress
				: s.vowel
			const startVowel = this.onset === "W" ? 0 : this.onset === "Y" ? 4 : nucleus
			const targetVowel = clamp(
				nucleus +
					gesture * (startVowel - nucleus) +
					scatter * (0.025 * colour + 0.04 * (2 - nucleus) * this.fatigue),
				0,
				VOWELS - 1
			)
			this.vowel +=
				(targetVowel - this.vowel) * decay(startVowel === nucleus ? seconds : 0.031, dt)
			if (s.mode === "Hybrid" || this.wasHybrid) this.colour(s.mode, dt, effort)
			this.lateral += ((this.onset === "L" ? gesture : 0) - this.lateral) * decay(0.015, dt)
			this.hum += (s.hum - this.hum) * decay(0.07, dt)
			if (
				ready &&
				this.noteAge > s.consonantTime * (1 + 0.36 * scatter * (who.prompt - 0.5))
			) {
				this.closing = 0
			}
			// Singers balance each other by ear: this evens out how loud each pitch and vowel leaves
			// the model at equal effort, and leaves a gentle rise with pitch. Lips shut, they lean in.
			this.balance +=
				(this.earBalance(this.vowel, this.pitch, this.hum) - this.balance) * decay(0.05, dt)
			const moving =
				this.lateral > 0.001 ||
				Math.abs(targetVowel - this.vowel) > 0.055 ||
				Math.abs(s.ring - this.lastRing) > 0.004 ||
				Math.abs(this.jaw - this.lastJaw) > 0.004
			this.shapeAge++
			if (moving || this.shapeAge > 3) {
				const poseDt = this.shapeAge * dt
				this.shapeAge = 0
				this.lastRing = s.ring
				this.pose(s, poseDt)
				this.dirty = true
			}
		}
		/** Shapes the tract for the vowel, before lips and tongue close it. */
		pose(s, dt) {
			const { n, open, shape, who } = this
			const { voice } = who
			const place = clamp(
				this.vowel + s.scatter * (who.vowel + 0.07 * this.mouth.step()),
				0,
				VOWELS - 1.001
			)
			const lower = Math.floor(place)
			const part = place - lower
			// Above the vowel's first resonance the pitch would lose it, so the jaw follows [9].
			const { r1 } = voice
			const steps = r1[0].length
			const wish = (this.hz * 1.02 * who.length) / voice.length
			let jaw = 0
			for (; jaw < steps - 1; jaw++) {
				const low = r1[lower][jaw] + part * (r1[lower + 1][jaw] - r1[lower][jaw])
				const high =
					r1[lower][jaw + 1] + part * (r1[lower + 1][jaw + 1] - r1[lower][jaw + 1])
				if (wish < high) {
					jaw += clamp((wish - low) / Math.max(1, high - low), 0, 1)
					break
				}
			}
			this.lastJaw = this.jaw
			const aperture = clamp(
				Math.min(jaw, steps - 1) / (steps - 1) +
					s.scatter * 0.018 * (this.pressure - 2 - this.fatigue),
				0,
				1
			)
			this.jaw += (aperture - this.jaw) * decay(0.011, dt)
			const a = lower * SECTIONS
			const b = a + SECTIONS
			const wideOpen = VOWELS * SECTIONS
			const ring = 1 - 0.32 * s.ring
			const wide = 1 + 0.12 * s.ring
			for (let i = 0; i < n; i++) {
				const at = i / n
				let d = shape[a + i] + part * (shape[b + i] - shape[a + i])
				d += this.jaw * (shape[wideOpen + i] - d)
				// The tube just above the folds, narrowed, gathers the singer's formant.
				d *= at < 0.12 ? ring : at < 0.35 ? wide : 1
				open[i] = d
			}
		}
		/**
		 * Lips, tongue and velum over the next `m` samples, and from the tract's areas the share of
		 * each wave turned back at every joint. True while they move, when steps have to be fine:
		 * a tract that changes shape by leaps clicks.
		 */
		speak(s, m) {
			const { n, area, joints, losses, lip, open, waves, v } = this
			const dt = m / rate
			if (
				!this.dirty &&
				!this.speaking &&
				!this.closing &&
				!this.consonant &&
				!this.velum &&
				this.hum < 1e-4 &&
				s.hum < 1e-4 &&
				this.nasalLeft <= 0
			) {
				return false
			}
			this.dirty = false
			// Muscles take time to get going as well as to arrive, hence two stages. The velum drops
			// before lips or tongue close, so no pressure builds up behind them.
			if (this.wait <= 0 && this.closing <= this.velum + 0.2) {
				this.pull += (this.closing - this.pull) * decay(0.01, dt)
			}
			this.consonant += (this.pull - this.consonant) * decay(0.01, dt)
			if (!this.closing && this.pull < 0.002 && this.consonant < 0.002) {
				this.consonant = this.pull = 0
			}
			const velum = Math.max(Math.min(1, this.hum * 1.6), this.closing, this.consonant)
			this.velumPull += (velum - this.velumPull) * decay(0.007, dt)
			this.velum += (this.velumPull - this.velum) * decay(0.007, dt)
			if (!velum && this.velumPull < 0.001 && this.velum < 0.001) {
				this.velum = this.velumPull = 0
			}
			if (this.velum) {
				this.nasalLeft = 0.15 * rate
			}
			this.nasalLeft -= m
			v[SCALAR.nasal] = this.nasalLeft > 0 ? 1 : 0
			// The velum is the first piece of the nose: shut, it is a wall to both sides.
			const port = Math.max(1e-4, this.velum * nose.port)
			if (port > this.port) {
				waves[7 * PAIRS] *= Math.sqrt(this.port / port)
			}
			this.port = port
			v[SCALAR.port] = port
			// Nearly shut it is all wall, and loses what would otherwise build up behind it.
			v[SCALAR.pinch] = loss(Math.min(port, noseAreas[1]))
			v[SCALAR.gate] = (port - noseAreas[1]) / (port + noseAreas[1])

			const shut = Math.max(this.hum, this.onset === "M" ? this.consonant : 0)
			const tongue = this.onset === "N" ? this.consonant : 0.58 * this.lateral
			for (let i = 0; i < n; i++) {
				let d = open[i]
				if (i >= n - 3) {
					d *= 1 - shut
				}
				if (i === this.tongueAt) {
					d *= 1 - tongue
				} else if (i === this.tongueAt - 1) {
					d *= 1 - 0.6 * tongue
				}
				const next = Math.max(6e-3, 0.25 * Math.PI * d * d)
				// A wall that opens fast does no work on the air: keep the energy of the waves inside,
				// or lips and tongue would let go with a burst.
				if (next > area[i]) {
					const calm = Math.sqrt(area[i] / next)
					const j = (i >> 1) + (i & 1 ? PAIRS : 0)
					waves[j] *= calm
					waves[2 * PAIRS + j] *= calm
				}
				area[i] = next
			}
			for (let i = 0; i < n - 1; i++) {
				joints[(i & 1) * PAIRS + (i >> 1)] =
					(area[i] - area[i + 1]) / (area[i] + area[i + 1])
			}
			for (let i = 0; i < n; i += 2) {
				losses[i >> 1] = loss(Math.min(area[i], area[i + 1]))
			}
			radiation(area[n - 1], lip)
			v[SCALAR.lip] = lip[0]
			v[SCALAR.lip + 1] = lip[1]
			v[SCALAR.lip + 2] = lip[2]
			v[SCALAR.lipGain] = Math.sqrt(area[n - 1] / Math.PI)
			v[SCALAR.entry] = (TRACHEA * area[0]) / (TRACHEA + area[0])
			v[SCALAR.entryZ] = RC / area[0]
			v[SCALAR.throatArea] = area[this.velumAt - 1]
			v[SCALAR.mouthArea] = area[this.velumAt]
			return this.pull !== this.consonant || Math.abs(velum - this.velum) > 1e-4
		}
	}

	/**
	 * The one correction made against recordings: over all four sections and five vowels these
	 * folds give the same small error against VocalSet, too little at the bottom and top and too much
	 * near 1 kHz, and this takes most of it back. [kind, Hz, Q or shelf slope, dB], after RBJ.
	 */
	const TRIM = [
		["low", 330, 0.7, 6],
		["bell", 1000, 0.8, -4.5],
		["high", 3800, 0.7, 5],
		// The one-dimensional tract omits upper-band wall and radiation
		// losses. Match the roll-off above the measured vowel formants.
		["high", 5700, 1, -17],
		["high", 11000, 0.8, -14]
	].map(([kind, hz, q, db]) => {
		const w = tau * Math.min(0.45, hz / rate)
		const cos = Math.cos(w)
		const alpha = Math.sin(w) / (2 * q)
		const a = 10 ** (db / 40)
		if (kind === "bell") {
			const k = 1 / (1 + alpha / a)
			return [
				(1 + alpha * a) * k,
				-2 * cos * k,
				(1 - alpha * a) * k,
				-2 * cos * k,
				(1 - alpha / a) * k
			]
		}
		const side = kind === "low" ? 1 : -1
		const root = 2 * Math.sqrt(a) * alpha
		const k = 1 / (a + 1 + side * (a - 1) * cos + root)
		return [
			a * (a + 1 - side * (a - 1) * cos + root) * k,
			side * 2 * a * (a - 1 - side * (a + 1) * cos) * k,
			a * (a + 1 - side * (a - 1) * cos - root) * k,
			-side * 2 * (a - 1 + side * (a + 1) * cos) * k,
			(a + 1 + side * (a - 1) * cos - root) * k
		]
	})
	function trim(x, n, state) {
		TRIM.forEach(([b0, b1, b2, a1, a2], k) => {
			let z1 = state[k * 2]
			let z2 = state[k * 2 + 1]
			for (let i = 0; i < n; i++) {
				const y = b0 * x[i] + z1
				z1 = b1 * x[i] - a1 * y + z2
				z2 = b2 * x[i] - a2 * y
				x[i] = y
			}
			// Dying tails would otherwise crawl through subnormal numbers.
			state[k * 2] = Math.abs(z1) < 1e-20 ? 0 : z1
			state[k * 2 + 1] = Math.abs(z2) < 1e-20 ? 0 : z2
		})
	}

	/** Delays of the hall: eight that feed each other, then two diffusers for each side. */
	const HALL = [0.0371, 0.0464, 0.0514, 0.0546, 0.0666, 0.0746, 0.0839, 0.0916]
	const DIFFUSERS = [0.0067, 0.0113, 0.0073, 0.0127]

	const channelState = () => ({
		bend: 0,
		pressure: 0,
		mod: 0,
		breath: 1,
		volume: 1,
		expression: 1,
		pedal: false
	})
	const tuning = [0, 0, 0, 0.1564, -0.1369, -0.0196, 0, 0.0196, 0.1369, -0.1564, 0, 0]
	const [SOPRANO, ALTO, TENOR, BASS] = [0, 1, 2, 3]
	const RING = 2048
	const TAPS = 16

	class Choir extends AudioWorkletProcessor {
		constructor(options) {
			super()
			this.settings = options.processorOptions.settings
			this.channels = Array.from({ length: 16 }, channelState)
			this.air = new WebAssembly.Instance(options.processorOptions.air).exports
			const { air } = this
			const { buffer } = air.memory
			noseTable(buffer, air.nose.value)
			this.lengths = new Int32Array(buffer, air.lines.value, 48)
			this.lines = new Float32Array(buffer, air.lines.value, 48)
			;[...HALL, ...DIFFUSERS].forEach((t, k) => {
				this.lengths[k * 4] = Math.round(t * rate)
			})
			this.bus = [0, 128].map((at) => new Float32Array(buffer, air.bus.value + at, CHUNK))
			this.singers = Array.from({ length: MAX_SINGERS }, (_, i) => new Singer(air, i))
			this.notes = []
			this.queue = []
			this.phrases = Array.from({ length: 16 }, () => ({ time: -Infinity, index: -1 }))
			this.bass = new Float64Array(16)
			this.phraseTime = 0
			this.phraseStart = 0
			this.phraseEnd = 0.8
			this.phraseDuration = 1.6
			this.at = 0
			this.trims = [new Float64Array(TRIM.length * 2), new Float64Array(TRIM.length * 2)]
			this.volume = this.settings.volume
			this.quiet = Infinity
			this.idle = true
			// Windowed sinc that carries the singers' rate up to the context's.
			this.past = [new Float64Array(TAPS + CHUNK), new Float64Array(TAPS + CHUNK)]
			this.sinc = Float64Array.from({ length: TAPS * up }, (_, i) => {
				const x = (i + 0.5) / up - TAPS / 2
				const window = 0.5 + 0.5 * Math.cos((tau * x) / TAPS)
				return x ? (Math.sin(Math.PI * x * 0.94) / (Math.PI * x)) * window : 0.94
			})
			const enqueue = (data) => {
				let index = this.queue.length
				while (index && this.queue[index - 1].time > data.time) {
					index--
				}
				this.queue.splice(index, 0, data)
			}
			if (options.processorOptions.events) {
				for (const data of options.processorOptions.events) {
					enqueue(data)
				}
			}
			this.port.onmessage = ({ data }) => {
				if (data.type === "settings") {
					if (
						JSON.stringify(this.settings.sequence) !==
						JSON.stringify(data.value.sequence)
					) {
						for (const phrase of this.phrases) phrase.time = -Infinity
					}
					this.settings = data.value
				} else if (data.type === "destroy" || data.type === "panic") {
					this.queue.length = this.notes.length = 0
					for (const phrase of this.phrases) phrase.time = -Infinity
					this.channels = Array.from({ length: 16 }, channelState)
					for (const singer of this.singers) {
						singer.next = undefined
						singer.held = false
						singer.kill = true
					}
					this.done = data.type === "destroy"
				} else {
					enqueue(data)
				}
			}
		}
		/** The section that takes a note. Near a border between sections, both send singers. */
		section(number) {
			const at = number + 1.6 * random()
			switch (this.settings.ensemble) {
				case "Sopranos":
					return SOPRANO
				case "Altos":
					return ALTO
				case "Tenors":
					return TENOR
				case "Basses":
					return BASS
				case "Women":
					return at > 66 ? SOPRANO : ALTO
				case "Men":
					return at > 55 ? TENOR : BASS
				default:
					return at > 67 ? SOPRANO : at > 60 ? ALTO : at > 52 ? TENOR : BASS
			}
		}
		on(event) {
			this.off(event, true)
			const s = this.settings
			const note = { ...event, pressure: 0, count: 0, sum: 0, rest: 0 }
			// Chord attacks within 40 ms share one syllable. After a phrase
			// break restart at the first syllable, independently per channel.
			const phrase = this.phrases[event.channel]
			const elapsed = event.time - phrase.time
			if (elapsed >= 0.04) {
				phrase.index =
					elapsed > 2.5 && !this.notes.some((n) => n.channel === event.channel)
						? 0
						: phrase.index + 1
				phrase.time = event.time
			}
			if (s.sequence?.length) note.syllable = s.sequence[phrase.index % s.sequence.length]
			this.notes.push(note)
			const fair = Math.max(1, Math.floor(MAX_SINGERS / this.notes.length))
			const wanted = Math.min(s.singers, fair)
			const late = (who) => (0.5 + 0.5 * random()) * (who.leader ? 0.023 : 0.055) * s.scatter
			for (let i = 0; i < wanted; i++) {
				const type = this.section(note.number)
				// Someone who has just let go of a note nearby carries on to this one.
				let near
				for (const singer of this.singers) {
					if (
						singer.active &&
						!singer.held &&
						!singer.kill &&
						singer.releaseAge < 0.09 &&
						singer.inhale <= 0 &&
						singer.who.type === type &&
						singer.note.channel === note.channel &&
						Math.abs(singer.pitch - note.number) <= 5 &&
						(!near ||
							Math.abs(singer.pitch - note.number) <
								Math.abs(near.pitch - note.number)) &&
						singer.pressure > 1
					) {
						near = singer
					}
				}
				if (near) {
					near.slur(note, late(near.who), s)
					continue
				}
				const singer = this.vacancy(note, fair)
				// Keep a standing roster. The same person returns to a line
				// after silence rather than rotating through all sixteen voices.
				const roster = people[type]
				let occupied = 0
				for (const other of this.singers) {
					if (other.active && other.held && !other.kill && other.who.type === type) {
						occupied |= other.who.bit
					}
					if (other.next && other.next[0].type === type) occupied |= other.next[0].bit
				}
				const available = ~occupied & ((1 << PEOPLE) - 1)
				const who = roster[available ? 31 - Math.clz32(available & -available) : i % PEOPLE]
				const delay = late(who)
				if (singer.active) {
					singer.next = [who, note, delay, s]
					singer.kill = true
				} else {
					singer.start(who, note, delay, s)
				}
			}
		}
		/** A seat for one more singer: empty, or the one that will be missed least. */
		vacancy(note, fair) {
			let best
			let least = Infinity
			// Stealing costs are only needed after all seats are occupied.
			for (const singer of this.singers) {
				if (!singer.active) return singer
			}
			const crowd = new Map()
			for (const { active, held, next, note: n } of this.singers) {
				if (active && held && !next) {
					crowd.set(n, (crowd.get(n) ?? 0) + 1)
				}
			}
			for (const singer of this.singers) {
				if (singer.next || singer.note === note) {
					continue
				}
				const cost =
					singer.kill || !singer.held
						? singer.pressure / 100
						: 1000 -
							10 * Math.max(0, crowd.get(singer.note) - fair) -
							Math.min(100, singer.age) / 1000
				if (cost < least) {
					least = cost
					best = singer
				}
			}
			return best ?? this.singers[0]
		}
		off({ channel, number }, now = false) {
			const state = this.channels[channel]
			this.notes = this.notes.filter((note) => {
				if (note.channel !== channel || note.number !== number) {
					return true
				}
				if (state.pedal && !now) {
					note.pedalled = true
					return true
				}
				this.let(note)
				return false
			})
		}
		let(note) {
			for (const singer of this.singers) {
				if (singer.next?.[1] === note) {
					singer.next = undefined
				} else if (singer.active && singer.note === note) {
					singer.release((random() * 0.5 + 0.5) * 0.05 * this.settings.scatter)
				}
			}
		}
		clear(test) {
			this.notes = this.notes.filter((note) => {
				if (test(note)) {
					this.let(note)
					return false
				}
				return true
			})
		}
		event(e) {
			const c = this.channels[e.channel]
			if (e.type === "on") {
				this.on(e)
			} else if (e.type === "off") {
				this.off(e)
			} else if (e.type === "poly") {
				for (const note of this.notes) {
					if (note.channel === e.channel && note.number === e.number) {
						note.pressure = e.value
					}
				}
			} else if (e.type === "cc") {
				switch (e.number) {
					case 1:
						c.mod = e.value
						break
					case 2:
						c.breath = 0.25 + 0.75 * e.value
						break
					case 7:
						c.volume = e.value
						break
					case 11:
						c.expression = 0.1 + 0.9 * e.value
						break
					case 64:
						c.pedal = e.value >= 0.5
						if (!c.pedal) {
							this.clear((note) => note.pedalled && note.channel === e.channel)
						}
						break
					case 120:
					case 123:
						this.clear((note) => note.channel === e.channel)
						if (e.number === 120) {
							for (const singer of this.singers) {
								if (singer.active && singer.note.channel === e.channel) {
									singer.next = undefined
									singer.held = false
									singer.kill = true
								}
							}
						}
						break
					case 121: {
						const volume = c.volume
						this.channels[e.channel] = { ...channelState(), volume }
						this.clear((note) => note.pedalled && note.channel === e.channel)
						break
					}
				}
			} else {
				c[e.type] = e.value
			}
		}
		/** Runs what is due. Notes that end as others begin go first, so their singers can carry on. */
		events(until) {
			let due = 0
			while (due < this.queue.length && this.queue[due].time <= until) {
				due++
			}
			if (!due) {
				return
			}
			const batch = this.queue.splice(0, due)
			const begun = new Set()
			const later = []
			for (const e of batch) {
				const key = `${e.channel}:${e.number}`
				if (e.type === "on") {
					begun.add(key)
					later.push(e)
				} else if (e.type === "off" && begun.has(key)) {
					later.push(e)
				} else {
					this.event(e)
				}
			}
			for (const e of later) {
				this.event(e)
			}
		}
		/** Sings `n` samples at the singers' own rate into the stereo bus. */
		chunk(n) {
			const { air, settings: s } = this
			let busy = false
			this.phraseTime += n / rate
			if (this.phraseTime >= this.phraseDuration) {
				this.phraseTime -= this.phraseDuration
				this.phraseDuration = 1.7 + 0.7 * random()
				this.phraseStart = this.phraseEnd
				this.phraseEnd = random()
			}
			const t = this.phraseTime / this.phraseDuration
			const phrase = this.phraseStart + (this.phraseEnd - this.phraseStart) * t * t * (3 - 2 * t)
			this.bass.fill(128)
			for (const note of this.notes) {
				this.bass[note.channel] = Math.min(this.bass[note.channel], note.number)
			}
			for (const note of this.notes) {
				note.sum = note.count = note.weight = 0
				const interval = (note.number - this.bass[note.channel]) % 12
				// Lean partway towards pure thirds, fifths and sixths.
				note.harmony = tuning[interval]
				note.swell = phrase
				note.prepare = 0
				note.rest -= n / rate
			}
			// With scheduled events a singer can ease off just before the
			// next articulation. Live input never waits for future events.
			for (const event of this.queue) {
				const ahead = event.time - this.now
				if (ahead > 0.065) break
				if (event.type !== "off" || this.channels[event.channel].pedal) continue
				for (const note of this.notes) {
					if (event.channel === note.channel && event.number === note.number) {
						note.prepare = 1 - ahead / 0.065
					}
				}
			}
			for (const singer of this.singers) {
				if (singer.active && singer.held && !singer.kill && singer.age) {
					const weight = singer.who.leader ? 2 : 1
					singer.note.sum += weight * (singer.offset + singer.correction)
					singer.note.weight += weight
					singer.note.count++
				}
			}
			for (const singer of this.singers) {
				if (!singer.active) {
					continue
				}
				if (singer.kill && (!singer.age || singer.fade <= 0)) {
					singer.active = false
					singer.kill = false
					const { next } = singer
					singer.next = undefined
					if (!next) {
						continue
					}
					singer.silence()
					singer.start(...next)
				}
				busy = true
				const c = this.channels[singer.note.channel]
				singer.move(s, c, n)
				if (
					!singer.held &&
					singer.wait <= 0 &&
					singer.pressure < 0.03 &&
					singer.draw < 0.001
				) {
					singer.active = false
					continue
				}
				if (!singer.age && singer.wait > 0) {
					continue
				}
				for (let from = 0; from < n;) {
					const to = singer.speaking ? Math.min(n, from + SLICE) : n
					singer.speaking = singer.speak(s, to - from)
					air.sing(singer.at, from, to)
					from = to
				}
				const fade = singer.fade
				singer.fade = singer.kill ? Math.max(0, fade - n / (0.008 * rate)) : 1
				const nextMute = s.muted && (s.muted[singer.who.type] & singer.who.bit) ? 0 : 1
				const prevMute = singer.muteGain ?? nextMute
				singer.muteGain = nextMute
				const { balance, loudness = balance } = singer
				singer.loudness = balance
				for (let side = 0; side < 2; side++) {
					const { line, level, echoes } = singer.stage[side]
					const gain = level * c.volume * LEVEL
					const start = gain * fade * loudness * prevMute
					const slope = (gain * singer.fade * balance * nextMute - start) / n
					air.place(singer.at, side, this.at + line, start, slope, n)
					if (s.reverb > 0) {
						for (const echo of echoes) {
							const send = echo.level * s.reverb
							air.place(
								singer.at,
								side,
								this.at + echo.line,
								start * send,
								slope * send,
								n
							)
						}
					}
				}
			}
			if (s.hall !== this.seconds) {
				this.seconds = s.hall
				HALL.forEach((t, k) => {
					this.lines[k * 4 + 3] = 10 ** ((-3 * t) / s.hall)
				})
			}
			air.hall(this.at, n, s.reverb)
			this.at = (this.at + n) & (RING - 1)
			const [left, right] = this.bus
			trim(left, n, this.trims[0])
			trim(right, n, this.trims[1])
			for (let i = 0; i < n; i++) {
				this.volume += 0.002 * (s.volume - this.volume)
				left[i] *= this.volume
				right[i] *= this.volume
			}
			this.quiet = busy ? 0 : this.quiet + n
		}
		process(_, outputs) {
			if (this.done) {
				return false
			}
			const [output] = outputs
			const length = output[0].length
			const tail =
				(this.settings.reverb > 0 ? Math.max(1.5, this.settings.hall * 1.5) : 0.25) * rate
			for (let from = 0; from < length; from += CHUNK * up) {
				const size = Math.min(CHUNK * up, length - from)
				this.now = currentTime + from / sampleRate
				this.events(this.now)
				const n = Math.ceil(size / up)
				// Once the hall has died away there is nothing left to compute.
				if (this.quiet > tail && !this.singers.some(({ active }) => active)) {
					if (!this.idle) {
						this.air.clearHall()
						this.trims[0].fill(0)
						this.trims[1].fill(0)
						this.past[0].fill(0)
						this.past[1].fill(0)
						this.idle = true
					}
					continue
				}
				this.idle = false
				this.chunk(n)
				for (let side = 0; side < output.length; side++) {
					const bus = this.bus[side & 1]
					if (up === 1) {
						for (let i = 0; i < size; i++) {
							output[side][from + i] = soft(bus[i])
						}
						continue
					}
					const past = this.past[side & 1]
					past.set(bus.subarray(0, n), TAPS)
					for (let i = 0; i < size; i++) {
						const base = 1 + Math.floor(i / up)
						const phase = up - 1 - (i % up)
						let sum = 0
						for (let k = 0; k < TAPS; k++) {
							sum += past[base + k] * this.sinc[k * up + phase]
						}
						output[side][from + i] = soft(sum)
					}
					past.copyWithin(0, n, TAPS + n)
				}
			}
			return true
		}
	}
	registerProcessor(config.name, Choir)
}