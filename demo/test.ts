import {
	CHOIR_NOSE,
	CHOIR_ONSETS,
	CHOIR_VOICES,
	CHOIR_VOWELS,
	ChoirEngine,
	loadChoirAir,
	type ChoirEnsemble
} from "../index.ts"

let context: AudioContext | undefined
let engine: ChoirEngine | undefined
let analyser: AnalyserNode | undefined

async function ensureLabEngine(): Promise<{
	context: AudioContext
	engine: ChoirEngine
	analyser: AnalyserNode
}> {
	if (!context) {
		context = new AudioContext()
		analyser = context.createAnalyser()
		analyser.fftSize = 4096
		engine = new ChoirEngine(context)
		engine.output.connect(analyser)
		analyser.connect(context.destination)
		startScope()
	}
	if (context.state === "suspended") {
		await context.resume()
	}
	await engine!.initialize()
	return { context, engine: engine!, analyser: analyser! }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

function hertz(note: number): number {
	return 440 * 2 ** ((note - 69) / 12)
}

function levelAt(x: Float32Array, hz: number, rate: number): number {
	let re = 0
	let im = 0
	for (let i = 0; i < x.length; i++) {
		const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)
		re += x[i] * w * Math.cos((2 * Math.PI * hz * i) / rate)
		im += x[i] * w * Math.sin((2 * Math.PI * hz * i) / rate)
	}
	return 10 * Math.log10(re * re + im * im + 1e-20)
}

async function renderOffline(
	seconds: number,
	patch: Record<string, unknown>,
	schedule: (eng: ChoirEngine) => void,
	rate = 44100
): Promise<Float32Array> {
	const offline = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate)
	const eng = new ChoirEngine(offline, offline.destination, {
		singers: 1,
		reverb: 0,
		scatter: 0,
		vibratoDepth: 0,
		volume: 42,
		...patch
	})
	// Queue events before initialize() so OfflineAudioContext receives them deterministically
	// via processorOptions without MessagePort delivery races.
	schedule(eng)
	await eng.initialize()
	const buffer = await offline.startRendering()
	eng.destroy()
	return buffer.getChannelData(0)
}

// SATB audition cards
const voiceGrid = document.getElementById("voice-grid")!
const SECTION_DEMO: {
	ensemble: ChoirEnsemble
	note: number
	label: string
	range: string
}[] = [
	{ ensemble: "Sopranos", note: 72, label: "Soprano", range: "C4–C6 (C5 test)" },
	{ ensemble: "Altos", note: 64, label: "Alto", range: "G3–F5 (E4 test)" },
	{ ensemble: "Tenors", note: 57, label: "Tenor", range: "C3–A4 (A3 test)" },
	{ ensemble: "Basses", note: 45, label: "Bass", range: "E2–E4 (A2 test)" }
]

for (const [idx, sec] of SECTION_DEMO.entries()) {
	const voice = CHOIR_VOICES[idx]
	const card = document.createElement("article")
	card.className = "card"
	card.innerHTML = `
		<h3>${sec.label}</h3>
		<p>Tract ${voice.length} cm &middot; Fold ${voice.fold} cm &middot; ${sec.range}</p>
	`
	const row = document.createElement("div")
	row.className = "pill-group"
	for (const [vIdx, vowel] of CHOIR_VOWELS.entries()) {
		const btn = document.createElement("button")
		btn.type = "button"
		btn.className = "pill"
		btn.textContent = vowel
		btn.addEventListener("click", async () => {
			const { engine: eng, context: ctx } = await ensureLabEngine()
			eng.allNotesOff()
			eng.configure({
				ensemble: sec.ensemble,
				singers: 1,
				vowel: (vIdx / (CHOIR_VOWELS.length - 1)) * 100,
				hum: 0,
				onset: "Open",
				vibratoDepth: 35,
				ring: 50,
				reverb: 22
			})
			const t = ctx.currentTime + 0.02
			eng.noteOn(sec.note, 96, 0, t)
			eng.noteOff(sec.note, 0, t + 1.1)
		})
		row.append(btn)
	}
	card.append(row)
	voiceGrid.append(card)
}

// Lab toolbar buttons
document.getElementById("sweep-vowels")!.addEventListener("click", async () => {
	const { engine: eng, context: ctx } = await ensureLabEngine()
	eng.allNotesOff()
	eng.configure({ ensemble: "Mixed", singers: 6, hum: 0, onset: "Open", reverb: 30 })
	const t = ctx.currentTime + 0.03
	for (const n of [45, 57, 64, 72]) eng.noteOn(n, 85, 0, t)
	for (let step = 0; step <= 40; step++) {
		eng.configure({ vowel: (step / 40) * 100 })
		await sleep(90)
	}
	for (const n of [45, 57, 64, 72]) eng.noteOff(n, 0)
})

document.getElementById("test-onsets")!.addEventListener("click", async () => {
	const { engine: eng, context: ctx } = await ensureLabEngine()
	eng.allNotesOff()
	for (const onset of CHOIR_ONSETS) {
		eng.configure({ ensemble: "Mixed", singers: 6, vowel: 50, hum: 0, onset, reverb: 25 })
		const t = ctx.currentTime + 0.03
		for (const n of [48, 55, 64, 72]) {
			eng.noteOn(n, 88, 0, t)
			eng.noteOff(n, 0, t + 0.9)
		}
		await sleep(1150)
	}
})

document.getElementById("test-hum")!.addEventListener("click", async () => {
	const { engine: eng, context: ctx } = await ensureLabEngine()
	eng.allNotesOff()
	eng.configure({ ensemble: "Mixed", singers: 6, vowel: 25, hum: 100, onset: "Open", reverb: 35 })
	const t = ctx.currentTime + 0.03
	for (const n of [45, 57, 64, 69]) {
		eng.noteOn(n, 84, 0, t)
		eng.noteOff(n, 0, t + 1.6)
	}
})

document.getElementById("stop-lab")!.addEventListener("click", () => {
	engine?.allNotesOff()
})

// In-browser DSP self-test suite (uses real OfflineAudioContext + AudioWorklet + WASM)
const diagResults = document.getElementById("diag-results")!

interface DiagCheck {
	name: string
	run: () => Promise<string>
}

const CHECKS: DiagCheck[] = [
	{
		name: "WASM SIMD kernel compiles",
		run: async () => {
			const mod = await loadChoirAir()
			if (!(mod instanceof WebAssembly.Module)) throw new Error("Not a WebAssembly.Module")
			const exports = WebAssembly.Module.exports(mod).map((e) => e.name)
			if (!exports.includes("sing") || !exports.includes("clearHall")) {
				throw new Error(`Missing exports: ${exports.join(", ")}`)
			}
			return `exports: ${exports.join(", ")}`
		}
	},
	{
		name: "MRI nasal tract volume matches 26.5 cm³",
		run: async () => {
			const vol = CHOIR_NOSE.areas.reduce((s, a) => s + a * 0.3, 0)
			if (Math.abs(vol - 26.5) >= 1) throw new Error(`got ${vol.toFixed(2)} cm³`)
			return `${vol.toFixed(2)} cm³`
		}
	},
	{
		name: "AudioWorklet renders finite pitch-accurate audio",
		run: async () => {
			const x = await renderOffline(1.0, { vowel: 50 }, (eng) => eng.noteOn(69, 90, 0, 0))
			const tail = x.slice(-22050)
			const r = rms(tail)
			if (!x.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)) {
				throw new Error("Non-finite or clipped sample")
			}
			if (r < 1e-3) throw new Error(`Too quiet (rms ${r})`)
			const [flat, right, sharp] = [-0.1, 0, 0.1].map((c) =>
				levelAt(tail, hertz(69 + c), 44100)
			)
			if (!(right > flat && right > sharp)) throw new Error("Out of tune")
			return `A4 rms=${r.toFixed(4)}, peak=${peak(tail).toFixed(4)}`
		}
	},
	{
		name: "Vowel formant shaping (Ah vs Ee second-formant gap)",
		run: async () => {
			const ah = (
				await renderOffline(1.0, { ensemble: "Tenors", vowel: 50 }, (e) =>
					e.noteOn(45, 90, 0, 0)
				)
			).slice(-22050)
			const ee = (
				await renderOffline(1.0, { ensemble: "Tenors", vowel: 100 }, (e) =>
					e.noteOn(45, 90, 0, 0)
				)
			).slice(-22050)
			const tilt = (x: Float32Array) =>
				levelAt(x, 9 * hertz(45), 44100) - levelAt(x, 19 * hertz(45), 44100)
			const diff = tilt(ah) - tilt(ee)
			if (!(diff > 10)) throw new Error(`Only ${diff.toFixed(1)} dB contrast`)
			return `+${diff.toFixed(1)} dB Ah-vs-Ee F2 contrast`
		}
	},
	{
		name: "Velocity dynamic range (> 12 dB)",
		run: async () => {
			const soft = (
				await renderOffline(1.0, { vowel: 50 }, (e) => e.noteOn(52, 19, 0, 0))
			).slice(-22050)
			const loud = (
				await renderOffline(1.0, { vowel: 50 }, (e) => e.noteOn(52, 127, 0, 0))
			).slice(-22050)
			const db = 20 * Math.log10(rms(loud) / rms(soft))
			if (!(db > 12)) throw new Error(`Only ${db.toFixed(1)} dB`)
			return `${db.toFixed(1)} dB range`
		}
	},
	{
		name: "M / N legato onsets stay click-free",
		run: async () => {
			const slur = (e: ChoirEngine) => {
				e.noteOn(64, 90, 0, 0)
				e.noteOff(64, 0, 0.7)
				e.noteOn(65, 90, 0, 0.7)
			}
			const open = await renderOffline(1.4, { onset: "Open", vowel: 50 }, slur)
			const m = await renderOffline(1.4, { onset: "M", vowel: 50 }, slur)
			const n = await renderOffline(1.4, { onset: "N", vowel: 50 }, slur)
			const ref = peak(open)
			const rm = peak(m) / ref
			const rn = peak(n) / ref
			if (!(ref > 1e-3 && rm < 1.6 && rn < 1.6)) {
				throw new Error(`ref=${ref.toFixed(4)} M=${rm.toFixed(2)}x N=${rn.toFixed(2)}x`)
			}
			return `M=${rm.toFixed(2)}x, N=${rn.toFixed(2)}x of open peak`
		}
	},
	{
		name: "Breath turbulence active on default soloist",
		run: async () => {
			const clear = (
				await renderOffline(1.0, { breathiness: 0, vowel: 50 }, (e) =>
					e.noteOn(64, 90, 0, 0)
				)
			).slice(-22050)
			const airy = (
				await renderOffline(1.0, { breathiness: 100, vowel: 50 }, (e) =>
					e.noteOn(64, 90, 0, 0)
				)
			).slice(-22050)
			const f = hertz(64)
			const delta = levelAt(airy, 9.5 * f, 44100) - levelAt(clear, 9.5 * f, 44100)
			if (!(delta > 6)) throw new Error(`Only +${delta.toFixed(1)} dB noise floor lift`)
			return `+${delta.toFixed(1)} dB between-harmonic noise lift`
		}
	}
]

document.getElementById("run-diagnostics")!.addEventListener("click", async () => {
	diagResults.innerHTML = ""
	for (const check of CHECKS) {
		const row = document.createElement("div")
		row.className = "diag-item"
		row.innerHTML = `
			<div>
				<strong>${check.name}</strong>
				<div class="detail">running...</div>
			</div>
			<span class="badge running">run</span>
		`
		diagResults.append(row)
		const detailEl = row.querySelector(".detail")!
		const badgeEl = row.querySelector(".badge")!
		try {
			const detail = await check.run()
			detailEl.textContent = detail
			badgeEl.textContent = "pass"
			badgeEl.className = "badge pass"
		} catch (err) {
			detailEl.textContent = err instanceof Error ? err.message : String(err)
			badgeEl.textContent = "fail"
			badgeEl.className = "badge fail"
		}
	}
})

// Oscilloscope + formant spectrum
function startScope(): void {
	const canvas = document.getElementById("lab-scope") as HTMLCanvasElement
	const ctx2d = canvas.getContext("2d")!
	const wave = new Float32Array(analyser!.fftSize)
	const freq = new Uint8Array(analyser!.frequencyBinCount)

	const draw = () => {
		requestAnimationFrame(draw)
		if (!analyser) return
		analyser.getFloatTimeDomainData(wave)
		analyser.getByteFrequencyData(freq)
		const { width, height } = canvas
		ctx2d.fillStyle = "#0c0e13"
		ctx2d.fillRect(0, 0, width, height)

		ctx2d.strokeStyle = "rgba(212, 155, 75, 0.7)"
		ctx2d.lineWidth = 1.5
		ctx2d.beginPath()
		const maxBin = Math.min(freq.length, 600)
		for (let i = 1; i < maxBin; i++) {
			const x = (Math.log(i) / Math.log(maxBin)) * width
			const y = height - (freq[i] / 255) * height * 0.9
			if (i === 1) ctx2d.moveTo(x, y)
			else ctx2d.lineTo(x, y)
		}
		ctx2d.stroke()

		ctx2d.strokeStyle = "#f1efe8"
		ctx2d.lineWidth = 1.5
		ctx2d.beginPath()
		for (let i = 0; i < wave.length; i += 4) {
			const x = (i / wave.length) * width
			const y = height * 0.5 - wave[i] * height * 0.7
			if (i === 0) ctx2d.moveTo(x, y)
			else ctx2d.lineTo(x, y)
		}
		ctx2d.stroke()
	}
	draw()
}

const capacity = document.querySelector<HTMLButtonElement>("#capacity")!
const report = document.getElementById("capacity-result")!
capacity.addEventListener("click", async () => {
	capacity.disabled = true
	report.textContent = "Preparing the live choir…"
	let choir: ChoirEngine | undefined
	try {
		const { context: ctx, engine: lab, analyser: meter } = await ensureLabEngine()
		lab.allNotesOff()
		choir = new ChoirEngine(ctx, meter, { singers: 12, volume: 16, mode: "Hybrid" })
		await choir.initialize()
		if (!choir.performance.buffered) {
			report.textContent = "Worker unavailable. This browser is using direct audio rendering."
			return
		}
		const start = ctx.currentTime + 0.15
		const chords = [
			[48, 55, 64, 72],
			[50, 57, 65, 74],
			[48, 55, 64, 72],
			[47, 54, 62, 71]
		]
		for (const [i, chord] of chords.entries()) {
			for (const key of chord) {
				choir.noteOn(key, 84, 0, start + i * 2)
				choir.noteOff(key, 0, start + i * 2 + 2)
			}
		}
		let max = 0
		const wave = new Float32Array(meter.fftSize)
		let level = 0
		while (ctx.currentTime < start + 8) {
			await sleep(100)
			if (ctx.state !== "running") throw Error("Audio context interrupted")
			meter.getFloatTimeDomainData(wave)
			level = Math.max(level, rms(wave))
			max = Math.max(max, choir.performance.voices)
			report.textContent = peakReport(max, choir)
		}
		report.textContent =
			(max === 48 && level > 0.001 && !choir.performance.underruns
				? "Passed. "
				: "Check playback. ") + peakReport(max, choir)
		await sleep(350)
	} catch (e) {
		report.textContent = String(e)
	} finally {
		choir?.destroy()
		capacity.disabled = false
	}
})

function peakReport(max: number, choir: ChoirEngine) {
	return `Peak of ${max} singers at ${choir.context.sampleRate} Hz. Buffer underruns: ${choir.performance.underruns}.`
}