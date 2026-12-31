import {
	CHOIR_CONTROLS,
	CHOIR_ENGINES,
	CHOIR_DEFAULTS,
	CHOIR_PHRASES,
	CHOIR_ENSEMBLES,
	CHOIR_KNOBS,
	CHOIR_ONSETS,
	CHOIR_STYLES,
	CHOIR_VOWELS,
	ChoirEngine,
	EVENT_CHOIR_CONFIG,
	matchChoirStyle,
	matchChoirVowel,
	type ChoirKnob
} from "../index.ts"

let context: AudioContext | undefined
let engine: ChoirEngine | undefined
let analyser: AnalyserNode | undefined
let chordHeld = false

const activeNotes = new Set<number>()
const keyEls = new Map<number, HTMLElement>()
const sliderEls = new Map<ChoirKnob, { input: HTMLInputElement; output: HTMLOutputElement }>()

async function ensureEngine(): Promise<ChoirEngine> {
	if (!context) {
		context = new AudioContext()
		analyser = context.createAnalyser()
		analyser.fftSize = 2048
		engine = new ChoirEngine(context)
		engine.output.connect(analyser)
		analyser.connect(context.destination)
		engine.addEventListener(EVENT_CHOIR_CONFIG, syncUI)
		syncUI()
		startScope()
	}
	if (context.state === "suspended") {
		await context.resume()
	}
	await engine!.initialize()
	return engine!
}

const currentOptions = () => engine?.options ?? CHOIR_DEFAULTS

async function patchSettings(patch: Record<string, unknown>): Promise<void> {
	const eng = await ensureEngine()
	eng.configure(patch)
}

function setActive(note: number, on: boolean): void {
	if (on) activeNotes.add(note)
	else activeNotes.delete(note)
	keyEls.get(note)?.classList.toggle("active", on)
}

async function playNote(note: number, velocity = 96): Promise<void> {
	const eng = await ensureEngine()
	setActive(note, true)
	await eng.noteOn(note, velocity)
}

function stopNote(note: number): void {
	if (!activeNotes.has(note)) return
	setActive(note, false)
	engine?.noteOff(note)
}

// Style pills
const stylePills = document.getElementById("style-pills")!
const styleButtons = new Map<string, HTMLButtonElement>()
for (const name of Object.keys(CHOIR_STYLES)) {
	const btn = document.createElement("button")
	btn.type = "button"
	btn.className = "pill"
	btn.textContent = name
	btn.addEventListener("click", () => void patchSettings(CHOIR_STYLES[name]))
	stylePills.append(btn)
	styleButtons.set(name, btn)
}

const selectors = new Map<HTMLButtonElement, () => boolean>()
for (const key of ["mode", "phrase"] as const) {
	for (const name of key === "mode" ? CHOIR_ENGINES : CHOIR_PHRASES) {
		const btn = document.createElement("button")
		btn.type = "button"
		btn.className = "pill"
		btn.textContent = name
		btn.addEventListener("click", () => void patchSettings({ [key]: name }))
		document.getElementById(key + "-pills")!.append(btn)
		selectors.set(btn, () => currentOptions()[key] === name)
	}
}

// Ensemble pills
const ensemblePills = document.getElementById("ensemble-pills")!
const ensembleButtons = new Map<string, HTMLButtonElement>()
for (const name of CHOIR_ENSEMBLES) {
	const btn = document.createElement("button")
	btn.type = "button"
	btn.className = "pill"
	btn.textContent = name
	btn.addEventListener("click", () => void patchSettings({ ensemble: name }))
	ensemblePills.append(btn)
	ensembleButtons.set(name, btn)
}

// Vowel pills
const vowelPills = document.getElementById("vowel-pills")!
const vowelButtons = new Map<string, HTMLButtonElement>()
for (const [index, name] of CHOIR_VOWELS.entries()) {
	const btn = document.createElement("button")
	btn.type = "button"
	btn.className = "pill"
	btn.textContent = name
	btn.addEventListener(
		"click",
		() => void patchSettings({ vowel: (index / (CHOIR_VOWELS.length - 1)) * 100 })
	)
	vowelPills.append(btn)
	vowelButtons.set(name, btn)
}

// Onset pills
const onsetPills = document.getElementById("onset-pills")!
const onsetButtons = new Map<string, HTMLButtonElement>()
for (const name of CHOIR_ONSETS) {
	const btn = document.createElement("button")
	btn.type = "button"
	btn.className = "pill"
	btn.textContent = name
	btn.addEventListener("click", () => void patchSettings({ onset: name }))
	onsetPills.append(btn)
	onsetButtons.set(name, btn)
}

// Sliders
const controlsGrid = document.getElementById("controls-grid")!
for (const key of CHOIR_KNOBS) {
	const [label, min, max, step] = CHOIR_CONTROLS[key]
	const wrap = document.createElement("div")
	wrap.className = "control"
	const head = document.createElement("div")
	head.className = "control-head"
	const lbl = document.createElement("label")
	lbl.htmlFor = `ctrl-${key}`
	lbl.textContent = label
	const out = document.createElement("output")
	head.append(lbl, out)
	const input = document.createElement("input")
	input.id = `ctrl-${key}`
	input.type = "range"
	input.min = String(min)
	input.max = String(max)
	input.step = String(step)
	input.addEventListener("input", () => {
		const value = Number(input.value)
		out.textContent = String(value)
		void patchSettings({ [key]: value })
	})
	wrap.append(head, input)
	controlsGrid.append(wrap)
	sliderEls.set(key, { input, output: out })
}

function syncUI(): void {
	const s = currentOptions()
	for (const [button, selected] of selectors) {
		button.classList.toggle("active", selected())
		button.setAttribute("aria-pressed", String(selected()))
	}
	const activeStyle = matchChoirStyle(s)
	const activeVowel = matchChoirVowel(s.vowel)
	for (const [name, btn] of styleButtons) btn.classList.toggle("active", name === activeStyle)
	for (const [name, btn] of ensembleButtons) btn.classList.toggle("active", name === s.ensemble)
	for (const [name, btn] of vowelButtons) btn.classList.toggle("active", name === activeVowel)
	for (const [name, btn] of onsetButtons) btn.classList.toggle("active", name === s.onset)
	for (const key of CHOIR_KNOBS) {
		const el = sliderEls.get(key)!
		el.input.value = String(s[key])
		el.output.textContent = String(s[key])
	}
}
syncUI()

// Playable keyboard: C2 (36) to C6 (84)
const keyboard = document.getElementById("keyboard")!
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
const isBlack = (n: number) => [1, 3, 6, 8, 10].includes(n % 12)
const whites: number[] = []
for (let n = 36; n <= 84; n++) {
	if (!isBlack(n)) whites.push(n)
}
let pointerDown = false
window.addEventListener("pointerup", () => {
	pointerDown = false
})
for (const n of whites) {
	const key = document.createElement("button")
	key.type = "button"
	key.className = "key-white"
	key.textContent = n % 12 === 0 ? `C${Math.floor(n / 12) - 1}` : ""
	key.setAttribute("aria-label", `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`)
	key.addEventListener("pointerdown", (e) => {
		e.preventDefault()
		pointerDown = true
		void playNote(n)
	})
	key.addEventListener("pointerenter", () => {
		if (pointerDown) void playNote(n)
	})
	key.addEventListener("pointerup", () => stopNote(n))
	key.addEventListener("pointerleave", () => {
		if (pointerDown) stopNote(n)
	})
	keyboard.append(key)
	keyEls.set(n, key)
}
let whiteIndex = 0
for (let n = 36; n <= 84; n++) {
	if (!isBlack(n)) {
		whiteIndex++
		continue
	}
	const key = document.createElement("button")
	key.type = "button"
	key.className = "key-black"
	key.style.left = `${(whiteIndex / whites.length) * 100}%`
	key.setAttribute("aria-label", `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`)
	key.addEventListener("pointerdown", (e) => {
		e.preventDefault()
		pointerDown = true
		void playNote(n)
	})
	key.addEventListener("pointerenter", () => {
		if (pointerDown) void playNote(n)
	})
	key.addEventListener("pointerup", () => stopNote(n))
	key.addEventListener("pointerleave", () => {
		if (pointerDown) stopNote(n)
	})
	keyboard.append(key)
	keyEls.set(n, key)
}

// Computer keyboard mapping
const KEY_MAP: Record<string, number> = {
	z: 48,
	s: 49,
	x: 50,
	d: 51,
	c: 52,
	v: 53,
	g: 54,
	b: 55,
	h: 56,
	n: 57,
	j: 58,
	m: 59,
	q: 60,
	"2": 61,
	w: 62,
	"3": 63,
	e: 64,
	r: 65,
	"5": 66,
	t: 67,
	"6": 68,
	y: 69,
	"7": 70,
	u: 71,
	i: 72
}
window.addEventListener("keydown", (e) => {
	if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
	const note = KEY_MAP[e.key.toLowerCase()]
	if (note !== undefined) void playNote(note)
})
window.addEventListener("keyup", (e) => {
	const note = KEY_MAP[e.key.toLowerCase()]
	if (note !== undefined) stopNote(note)
})

// Built-in choral phrases
document.getElementById("cadence-btn")!.addEventListener("click", async () => {
	const eng = await ensureEngine()
	await eng.singCadence()
})

document.getElementById("minor-btn")!.addEventListener("click", async () => {
	const eng = await ensureEngine()
	const start = eng.context.currentTime + 0.05
	const beat = 1.5
	const chords = [
		[45, 57, 64, 72],
		[41, 57, 65, 72],
		[43, 55, 62, 71],
		[48, 55, 64, 72],
		[45, 57, 64, 72],
		[50, 57, 65, 69],
		[40, 56, 64, 71],
		[45, 57, 64, 69]
	]
	for (const [bar, chord] of chords.entries()) {
		for (const note of chord) {
			eng.noteOn(note, 80, 14, start + bar * beat)
			eng.noteOff(note, 14, start + (bar + 1) * beat - 0.005)
		}
	}
})

const holdBtn = document.getElementById("hold-chord-btn")!
const HOLD_CHORD = [45, 57, 64, 72]
holdBtn.addEventListener("click", async () => {
	const eng = await ensureEngine()
	chordHeld = !chordHeld
	holdBtn.classList.toggle("active", chordHeld)
	if (chordHeld) {
		for (const n of HOLD_CHORD) {
			setActive(n, true)
			eng.noteOn(n, 84, 0)
		}
	} else {
		for (const n of HOLD_CHORD) {
			setActive(n, false)
			eng.noteOff(n, 0)
		}
	}
})

document.getElementById("panic-btn")!.addEventListener("click", () => {
	chordHeld = false
	holdBtn.classList.remove("active")
	for (const n of [...activeNotes]) setActive(n, false)
	engine?.allNotesOff()
})

// Web MIDI
const midiBtn = document.getElementById("midi-btn")!
const midiStatus = document.getElementById("midi-status")!
midiBtn.addEventListener("click", async () => {
	if (!navigator.requestMIDIAccess) {
		midiStatus.textContent = "Web MIDI unsupported"
		return
	}
	try {
		const access = await navigator.requestMIDIAccess()
		let count = 0
		for (const input of access.inputs.values()) {
			count++
			input.onmidimessage = async (msg) => {
				const data = msg.data
				if (!data || data.length < 2) return
				const status = data[0] & 0xf0
				const ch = data[0] & 0x0f
				const eng = await ensureEngine()
				if (status === 0x90 && data[2] > 0) {
					setActive(data[1], true)
					eng.noteOn(data[1], data[2], ch)
				} else if (status === 0x80 || (status === 0x90 && data[2] === 0)) {
					setActive(data[1], false)
					eng.noteOff(data[1], ch)
				} else if (status === 0xb0) {
					eng.controlChange(data[1], data[2], ch)
				} else if (status === 0xe0) {
					eng.pitchBend(data[1] | (data[2] << 7), ch)
				} else if (status === 0xd0) {
					eng.channelPressure(data[1], ch)
				} else if (status === 0xa0) {
					eng.polyPressure(data[1], data[2], ch)
				}
			}
		}
		midiStatus.textContent = count ? `MIDI ready (${count})` : "No MIDI inputs found"
	} catch {
		midiStatus.textContent = "MIDI permission denied"
	}
})

// Oscilloscope + spectrum visualizer
function startScope(): void {
	const canvas = document.getElementById("scope") as HTMLCanvasElement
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

		// Background log-spectrum bars
		const bins = 96
		ctx2d.fillStyle = "rgba(212, 155, 75, 0.22)"
		for (let i = 0; i < bins; i++) {
			const idx = Math.min(freq.length - 1, Math.floor(Math.pow(freq.length / 2, i / bins)))
			const h = (freq[idx] / 255) * height * 0.9
			ctx2d.fillRect((i / bins) * width, height - h, width / bins - 2, h)
		}

		// Waveform trace
		ctx2d.strokeStyle = "#f0b865"
		ctx2d.lineWidth = 2
		ctx2d.beginPath()
		for (let i = 0; i < wave.length; i += 2) {
			const x = (i / wave.length) * width
			const y = height * 0.5 - wave[i] * height * 0.85
			if (i === 0) ctx2d.moveTo(x, y)
			else ctx2d.lineTo(x, y)
		}
		ctx2d.stroke()
	}
	draw()
}