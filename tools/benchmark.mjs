// Direct DSP throughput and individual 128-frame render times. The live queue is tested in Voice Lab.
import fs from "node:fs"
import { choirProcessorConfig, CHOIR_DEFAULTS, toProcessorSettings } from "../src/models.ts"
import register from "../src/processor.js"
const air = new WebAssembly.Module(fs.readFileSync(new URL("../src/air.wasm", import.meta.url)))
const rate = (globalThis.sampleRate = Number(process.argv[2] || 48000))
globalThis.AudioWorkletProcessor = class {
	port = {}
}
let Processor
globalThis.registerProcessor = (_, ctor) => (Processor = ctor)
register(choirProcessorConfig("benchmark"))
const settings = toProcessorSettings({
	...CHOIR_DEFAULTS,
	singers: 12,
	mode: process.argv[3] || "Organic",
	onset: process.argv[4] || "Open"
})
const events = [48, 55, 64, 72].map((number) => ({
	number,
	type: "on",
	time: 0,
	channel: 0,
	velocity: 0.7
}))
const p = new Processor({ processorOptions: { settings, air, events } })
const outputs = [[new Float32Array(128), new Float32Array(128)]]
const times = [],
	limit = 128000 / rate
let energy = 0,
	worst = 0
const frames = Math.ceil((rate * 4) / 128)
for (let i = 0; i < frames; i++) {
	globalThis.currentTime = (i * 128) / rate
	const now = performance.now()
	p.process([], outputs)
	const elapsed = performance.now() - now
	if (currentTime >= 1) times.push(elapsed)
	else worst = Math.max(worst, elapsed)
	for (const v of outputs[0][0]) energy += v * v
}
times.sort((a, b) => a - b)
const n = times.length
const voices = p.singers.filter((s) => s.active).length
if (voices !== 48 || !(energy > 0 && Number.isFinite(energy))) throw Error("Invalid render")
console.log({
	rate,
	voices,
	mode: settings.mode,
	limit,
	mean: times.reduce((x, y) => x + y) / n,
	p95: times[Math.floor(n * 0.95)],
	p99: times[Math.floor(n * 0.99)],
	late: times.filter((t) => t > limit).length,
	n,
	worstFirstSecond: worst,
	rms: Math.sqrt(energy / (frames * 128))
})