import { readFileSync } from "node:fs"
import { afterAll, describe, expect, it, vi } from "vitest"
import {
	CHOIR_DEFAULTS,
	CHOIR_ENGINES,
	parseSyllables,
	CHOIR_STYLES,
	CHOIR_VOWELS,
	choirProcessorConfig,
	matchChoirStyle,
	matchChoirVowel,
	sanitiseChoirSettings,
	toProcessorSettings,
	type ChoirProcessorSettings
} from "../src/models.ts"
import register from "../src/processor.js"
import { CHOIR_NOSE, CHOIR_VOICES } from "../src/voices.ts"

const RATE = 44100
const air = new WebAssembly.Module(readFileSync(new URL("../src/air.wasm", import.meta.url)))
const settings: ChoirProcessorSettings = {
	ensemble: "Mixed",
	onset: "Open",
	singers: 1,
	vowel: 2,
	hum: 0,
	vibrato: 0,
	vibratoRate: 1,
	scatter: 0,
	breathiness: 0.25,
	support: 1,
	ring: 0.3,
	attack: 0.09,
	release: 0.18,
	glide: 1,
	consonantTime: 0.07,
	tune: 0,
	hall: 2,
	reverb: 0,
	volume: 1
}
type Event = { type: string; number: number; time: number; velocity?: number; value?: number }

afterAll(() => vi.unstubAllGlobals())

function sing(
	events: Event[],
	seconds: number,
	patch = {},
	rate = RATE,
	inspect?: (node: any, time: number) => void
): Float32Array {
	let Processor: any
	vi.stubGlobal("sampleRate", rate)
	vi.stubGlobal("currentTime", 0)
	vi.stubGlobal(
		"AudioWorkletProcessor",
		class {
			port: { onmessage?: (event: { data: unknown }) => void } = {}
		}
	)
	vi.stubGlobal("registerProcessor", (_: string, type: unknown) => {
		Processor = type
	})
	register(choirProcessorConfig("choir-test"))
	const node = new Processor({
		processorOptions: { air, settings: { ...settings, ...patch } }
	})
	for (const event of events) {
		node.port.onmessage({ data: { channel: 0, velocity: 0.7, ...event } })
	}
	const blocks = Math.ceil((seconds * rate) / 128)
	const left = new Float32Array(blocks * 128)
	const right = new Float32Array(128)
	for (let i = 0; i < blocks; i++) {
		vi.stubGlobal("currentTime", (i * 128) / rate)
		node.process([], [[left.subarray(i * 128, (i + 1) * 128), right]])
		inspect?.(node, (i * 128) / rate)
	}
	return left
}
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12)
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length)
const peak = (x: Float32Array) => x.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
/** Level in dB at one frequency. */
function level(x: Float32Array, hz: number, rate = RATE) {
	let re = 0
	let im = 0
	x.forEach((v, i) => {
		const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)
		re += v * w * Math.cos((2 * Math.PI * hz * i) / rate)
		im += v * w * Math.sin((2 * Math.PI * hz * i) / rate)
	})
	return 10 * Math.log10(re * re + im * im + 1e-20)
}
const held = (note: number, patch = {}, velocity = 0.7, rate = RATE) =>
	sing([{ type: "on", number: note, time: 0, velocity }], 1.2, patch, rate).slice(-rate / 2)

describe("choir models and settings", () => {
	it("sanitises out-of-range settings and matches named styles and vowels", () => {
		const s = sanitiseChoirSettings(
			{ singers: 99, vowel: -10, hall: 50, ensemble: "Unknown" as any },
			CHOIR_DEFAULTS
		)
		expect(s.singers).toBe(12)
		expect(s.vowel).toBe(0)
		expect(s.hall).toBe(6)
		expect(s.ensemble).toBe("Mixed")
		expect(matchChoirVowel(0)).toBe("Oo")
		expect(matchChoirVowel(50)).toBe("Ah")
		expect(matchChoirVowel(33)).toBeUndefined()
		const cathedral = sanitiseChoirSettings(CHOIR_STYLES.Cathedral, CHOIR_DEFAULTS)
		expect(matchChoirStyle(cathedral)).toBe("Cathedral")
		expect(toProcessorSettings(cathedral).reverb).toBeCloseTo(0.6)
	})
})

describe("choir voices", () => {
	it("has every section, vowel and resonance the processor reads", () => {
		expect(CHOIR_VOICES.map(({ name }) => name)).toEqual(["Soprano", "Alto", "Tenor", "Bass"])
		for (const voice of CHOIR_VOICES) {
			expect(voice.diameters).toHaveLength(CHOIR_VOWELS.length + 1)
			expect(voice.diameters.every((row) => row.length === 44)).toBe(true)
			expect(voice.r1).toHaveLength(CHOIR_VOWELS.length)
			expect(voice.levels).toHaveLength(CHOIR_VOWELS.length)
		}
	})
	it("keeps the nasal volume measured from MRI, 26.5 cm³", () => {
		const volume = CHOIR_NOSE.areas.reduce((sum, area) => sum + area * 0.3, 0)
		expect(Math.abs(volume - 26.5)).toBeLessThan(1)
	})
})

describe("choir processor", () => {
	it.each([
		[45, 44100],
		[57, 48000],
		[69, 96000],
		[79, 192000]
	])("sings MIDI %i in tune at %i Hz", (note, rate) => {
		const x = held(note, {}, 0.7, rate)
		const partial = note < 60 ? 3 : 1
		const [flat, right, sharp] = [-0.1, 0, 0.1].map((cents) =>
			level(x, partial * hertz(note + cents), rate)
		)
		expect(right).toBeGreaterThan(flat)
		expect(right).toBeGreaterThan(sharp)
	})
	it("shapes vowels: Ee has a gap where Ah has its second resonance", () => {
		const tilt = (vowel: number) => {
			const x = held(45, { ensemble: "Tenors", vowel })
			return level(x, 9 * hertz(45)) - level(x, 19 * hertz(45))
		}
		expect(tilt(2)).toBeGreaterThan(tilt(4) + 10)
	})
	it("grows louder and brighter with velocity", () => {
		const [soft, loud] = [0.15, 1].map((velocity) => held(52, {}, velocity))
		expect(20 * Math.log10(rms(loud) / rms(soft))).toBeGreaterThan(12)
		const top = (x: Float32Array) => level(x, 16 * hertz(52)) - level(x, hertz(52))
		expect(top(loud)).toBeGreaterThan(top(soft))
	})
	it.each(["M", "N"])("begins on %s without a burst or a click, slurred or not", (onset) => {
		const events = [
			{ type: "on", number: 64, time: 0 },
			{ type: "off", number: 64, time: 0.8 },
			{ type: "on", number: 65, time: 0.8 }
		]
		const plain = peak(sing(events, 1.6))
		const spoken = sing(events, 1.6, { onset })
		expect(peak(spoken)).toBeLessThan(plain * 1.6)
		const corners = spoken.map((v, i) => (i < 2 ? 0 : v - 2 * spoken[i - 1] + spoken[i - 2]))
		const steady = peak(corners.slice(1.3 * RATE, 1.55 * RATE))
		expect(peak(corners.slice(0.79 * RATE, 1.1 * RATE))).toBeLessThan(steady * 3)
	})
	it("hums through the nose", () => {
		const hum = held(50, { hum: 1 })
		expect(rms(hum)).toBeGreaterThan(1e-3)
		expect(level(hum, 5 * hertz(50))).toBeLessThan(level(held(50), 5 * hertz(50)))
	})
	it("falls silent after a note, and at once after a panic controller", () => {
		const note = { type: "on", number: 60, time: 0 }
		const released = sing([note, { type: "off", number: 60, time: 0.5 }], 2.5)
		expect(peak(released.slice(-4410))).toBeLessThan(1e-4)
		const stopped = sing([note, { type: "cc", number: 120, value: 0, time: 0.5 }], 1)
		expect(peak(stopped.slice(-4410))).toBeLessThan(1e-4)
	})
	it("stays finite and bounded with every singer in use at extreme settings", () => {
		const events = Array.from({ length: 12 }, (_, i) => [
			{ type: "on", number: 24 + i * 8, time: i * 0.05, velocity: 1 },
			{ type: "off", number: 24 + i * 8, time: 0.7 + i * 0.03 }
		]).flat()
		events.sort((a, b) => a.time - b.time)
		const x = sing(events, 1.5, {
			singers: 12,
			support: 1.5,
			breathiness: 1,
			scatter: 2,
			vibrato: 1.2,
			vowel: 3.9,
			onset: "N",
			reverb: 1
		})
		expect(x.every((v) => Math.abs(v) <= 1)).toBe(true)
		expect(rms(x)).toBeGreaterThan(1e-3)
	})
	it("gives every singer active breath turbulence, including the first soloist", () => {
		const clear = held(64, { breathiness: 0 }, 0.7)
		const airy = held(64, { breathiness: 1 }, 0.7)
		const f = hertz(64)
		expect(level(airy, 9.5 * f)).toBeGreaterThan(level(clear, 9.5 * f) + 6)
	})
	it("morphs smoothly across vowel boundaries without level steps", () => {
		const below = held(76, { ensemble: "Sopranos", vowel: 2.48 })
		const above = held(76, { ensemble: "Sopranos", vowel: 2.52 })
		expect(Math.abs(20 * Math.log10(rms(above) / rms(below)))).toBeLessThan(1)
	})
	it("holds notes under sustain pedal and silences delayed singers on panic", () => {
		const pedalled = sing(
			[
				{ type: "cc", number: 64, value: 1, time: 0 },
				{ type: "on", number: 60, time: 0 },
				{ type: "off", number: 60, time: 0.3 },
				{ type: "cc", number: 64, value: 0, time: 0.8 }
			],
			1.2
		)
		expect(rms(pedalled.slice(0.5 * RATE, 0.75 * RATE))).toBeGreaterThan(
			rms(pedalled.slice(0.15 * RATE, 0.28 * RATE)) * 0.5
		)
		expect(peak(pedalled.slice(-2205))).toBeLessThan(1e-3)
		const panicking = sing(
			[
				{ type: "on", number: 60, time: 0 },
				{ type: "cc", number: 120, value: 0, time: 0.005 }
			],
			0.4,
			{ singers: 6, scatter: 2 }
		)
		expect(peak(panicking.slice(0.03 * RATE))).toBeLessThan(1e-4)
	})
	it("stops processing at once when destroyed", () => {
		let Processor: any
		vi.stubGlobal("sampleRate", RATE)
		vi.stubGlobal("currentTime", 0)
		vi.stubGlobal(
			"AudioWorkletProcessor",
			class {
				port: { onmessage?: (event: { data: unknown }) => void } = {}
			}
		)
		vi.stubGlobal("registerProcessor", (_: string, type: unknown) => {
			Processor = type
		})
		register(choirProcessorConfig("choir-destroy-test"))
		const node = new Processor({ processorOptions: { air, settings } })
		const out = [new Float32Array(128), new Float32Array(128)]
		expect(node.process([], [out])).toBe(true)
		node.port.onmessage({ data: { type: "destroy" } })
		expect(node.process([], [out])).toBe(false)
	})
})

describe("ensemble phrasing and source", () => {
	const note = { type: "on", number: 55, time: 0 }

	it("keeps breath support during scattered legato and follows the nearest line", () => {
		let watched = 0
		let minimum = Infinity
		const events = [
			note,
			{ ...note, number: 59 },
			{ type: "off", number: 55, time: 1 },
			{ type: "off", number: 59, time: 1 },
			{ ...note, time: 1, number: 60 },
			{ ...note, time: 1, number: 56 }
		]
		sing(events, 1.2, { ensemble: "Tenors", singers: 4, scatter: 1 }, RATE, (node, time) => {
			if (time < 1 || time > 1.06) return
			for (const s of node.singers) {
				if (s.active && s.wait > 0) {
					expect(Math.abs(s.pitch - s.note.number)).toBeLessThan(1.1)
					minimum = Math.min(minimum, s.pressure)
					watched++
				}
			}
		})
		expect(watched).toBeGreaterThan(0)
		expect(minimum).toBeGreaterThan(1.5)
	})

	it("staggers actual inward breaths without silencing the whole unison", () => {
		const rested = new Set()
		let overlap = 0
		let adapting = false
		const x = sing([note], 12, { scatter: 1, singers: 4 }, RATE, (node) => {
			let count = 0
			for (const s of node.singers) {
				if (s.active && s.v[7] < 0) {
					rested.add(s)
					count++
				}
				if (Math.abs(s.correction) > 0.005) adapting = true
			}
			overlap = Math.max(overlap, count)
		})
		expect(rested.size).toBe(4)
		expect(overlap).toBe(1)
		expect(adapting).toBe(true)
		for (let i = RATE; i < 12 * RATE; i += RATE / 4) {
			expect(rms(x.subarray(i, i + RATE / 4))).toBeGreaterThan(1e-3)
		}
	}, 15000)

	it.each(["L", "H", "W", "Y"])("articulates %s before settling on the vowel", (onset) => {
		const a = sing([note], 1)
		const b = sing([note], 1, { onset })
		const difference = b.map((v, i) => v - a[i])
		expect(rms(difference.slice(0, RATE / 5))).toBeGreaterThan(1e-4)
		expect(rms(b.slice(-RATE / 4)) / rms(a.slice(-RATE / 4))).toBeCloseTo(1, 1)
	})

	it("limits high-frequency spikes from fold contact", () => {
		const x = held(60, { ensemble: "Tenors", singers: 8, scatter: 1, vibrato: 0.14 })
		const corners = x.slice(2).map((v, i) => v - 2 * x[i + 1] + x[i])
		expect(peak(corners) / rms(x)).toBeLessThan(1.5)
	})

	it("reflects each singer after the direct wave, only with the room enabled", () => {
		const difference = sing([note], 0.2, { reverb: 0.6 })
		const dry = sing([note], 0.2)
		const residual = difference.map((v, i) => v - dry[i])
		expect(peak(residual.slice(0, 0.01 * RATE))).toBeLessThan(1e-6)
		expect(rms(residual.slice(0.05 * RATE, 0.08 * RATE))).toBeGreaterThan(1e-6)
	})
})

describe("solo models and conducting", () => {
	it("renders three distinct, stable dry voices", () => {
		const takes = CHOIR_ENGINES.map((mode) =>
			held(60, { mode, ensemble: "Tenors", vibrato: 0.16, scatter: 0.7 })
		)
		for (const x of takes) {
			expect(rms(x)).toBeGreaterThan(0.001)
			expect(peak(x)).toBeLessThan(1)
		}
		for (const i of [1, 2]) {
			expect(rms(takes[i].map((x, k) => x - takes[i - 1][k]))).toBeGreaterThan(0.0001)
		}
	})

	it("adapts Hybrid timbre to dynamics and leaves Organic unfiltered", () => {
		function gains(mode: string, velocity: number) {
			let result: number[] = []
			sing([{ type: "on", number: 58, time: 0, velocity }], 0.6,
				{ mode, ensemble: "Tenors" }, RATE, (node) => {
					result = Array.from(node.singers[0].v.slice(57, 62))
				})
			return result
		}
		expect(gains("Organic", 0.7)).toEqual([1, 1, 1, 1, 1])
		const soft = gains("Hybrid", 0.4)
		const loud = gains("Hybrid", 1)
		expect([...soft, ...loud].every(x => x > 0.39 && x < 2.52)).toBe(true)
		expect(Math.max(...soft.map((x, i) => Math.abs(x - loud[i])))).toBeGreaterThan(0.05)
	})

	it.each(["Organic", "Hybrid"])("varies held vowels without repeating the same take in %s", (mode) => {
		let changes = 0
		let last = -1
		const audio = sing(
			[{ type: "on", number: 55, time: 0 }, { type: "off", number: 55, time: 4 }],
			4.5,
			{ mode, scatter: 1, vibrato: 0.25, vibratoRate: 1.5 },
			RATE,
			(node) => {
				const singer = node.singers[0]
				if (!singer.held) return
				if (last >= 0 && singer.traceTime < last) {
					expect(singer.take).not.toBe(singer.previousTake)
					changes++
				}
				last = singer.traceTime
			}
		)
		expect(changes).toBeGreaterThan(2)
		expect(rms(audio)).toBeGreaterThan(0)
		expect(audio.every(Number.isFinite)).toBe(true)
	})

	it("keeps a singer between detached notes and lets the upper folds lag", () => {
		const identities = new Set()
		let lag = 0,
			asymmetry = 0
		sing(
			[
				{ type: "on", time: 0, number: 55 },
				{ type: "off", time: 0.4, number: 55 },
				{ type: "on", time: 1.2, number: 57 }
			],
			1.7,
			{ mode: "Organic", ensemble: "Tenors" },
			RATE,
			(node) => {
				for (const singer of node.singers) {
					if (!singer.held) continue
					identities.add(singer.who)
					const v = singer.v
					lag = Math.max(lag, Math.abs(v[48] - v[52]))
					asymmetry = Math.max(asymmetry, Math.abs(v[48] - v[50]))
				}
			}
		)
		expect(identities.size).toBe(1)
		expect(lag).toBeGreaterThan(0.1)
		expect(asymmetry).toBeGreaterThan(0.001)
	})

	it("shares syllables across chords and glides through diphthongs", () => {
		const sequence = parseSyllables("Lah-ee  Moh")
		expect(sequence).toEqual([
			{ onset: "L", from: 2, to: 4 },
			{ onset: "M", from: 1, to: 1 }
		])
		expect(parseSyllables("Lah XYZ")).toEqual([])
		const onsets = new Set<string>()
		let lastVowel = 0
		sing(
			[
				{ type: "on", time: 0, number: 55 },
				{ type: "on", time: 0.01, number: 59 },
				{ type: "on", time: 1, number: 62 }
			],
			1.2,
			{ sequence, mode: "Hybrid" },
			RATE,
			(node, t) => {
				if (t > 0.9 && t < 1) lastVowel = node.singers[0].vowel
				if (t > 1.1) for (const n of node.notes) onsets.add(n.number + n.syllable.onset)
			}
		)
		expect(lastVowel).toBeGreaterThan(3.9)
		expect([...onsets]).toEqual(["55L", "59L", "62M"])
	})

	it("mutes individual singers via per-section bitmasks", () => {
		const notes = [
			{ type: "on", time: 0, number: 60 },
			{ type: "off", time: 0.4, number: 60 }
		]
		const full = sing(notes, 0.5, { singers: 4, reverb: 0, muted: [0, 0, 0, 0] })
		const silent = sing(notes, 0.5, {
			singers: 4,
			reverb: 0,
			muted: [0xffff, 0xffff, 0xffff, 0xffff]
		})
		const peak = (buf: Float32Array) => {
			let max = 0
			for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]))
			return max
		}
		expect(peak(full)).toBeGreaterThan(0.01)
		expect(peak(silent)).toBeLessThan(1e-5)
	})
})