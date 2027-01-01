import fs from "node:fs"
import register from "../src/processor.js"
import { choirProcessorConfig, CHOIR_DEFAULTS, toProcessorSettings } from "../src/models.ts"
import path from "node:path"
function render(options, events, seconds) {
	let Processor
	globalThis.currentTime = 0
	globalThis.sampleRate = 44100
	globalThis.AudioWorkletProcessor = class {
		port = {}
	}
	globalThis.registerProcessor = (_, ctor) => {
		Processor = ctor
	}
	register(choirProcessorConfig("calibration"))
	const air = new WebAssembly.Module(fs.readFileSync(new URL("../src/air.wasm", import.meta.url)))
	const settings = {
		...toProcessorSettings(CHOIR_DEFAULTS),
		...options,
		mode: process.argv[3] ?? "Physical"
	}
	const node = new Processor({
		processorOptions: {
			air,
			settings,
			events: events.map((e) => ({ channel: 0, velocity: 0.7, ...e }))
		}
	})
	const L = new Float32Array(Math.ceil((seconds * 44100) / 128) * 128)
	const R = new Float32Array(128)
	for (let i = 0; i < L.length; i += 128) {
		globalThis.currentTime = i / 44100
		node.process([], [[L.subarray(i, i + 128), R]])
	}
	return { L }
}
fs.mkdirSync(process.argv[2], { recursive: true })
for (const velocity of [0.4, 0.7, 1]) {
	for (const [type, ensemble] of ["Sopranos", "Altos", "Tenors", "Basses"].entries()) {
		for (let vowel = 0; vowel < 5; vowel++)
			for (let i = -2; i <= 2; i++) {
				const number = [72, 66, 58, 50][type] + i * 3
				const { L } = render(
					{ ensemble, singers: 1, scatter: 0, vibrato: 0, reverb: 0, vowel, volume: 0.15 },
					[{ type: "on", number, velocity, time: 0 }],
					0.72
				)
				fs.writeFileSync(
					path.join(process.argv[2], "train-" + type + "-" + vowel + "-" + number + "-" + Math.round(velocity * 10) + ".raw"),
					Buffer.from(L.slice(-16384).buffer)
				)
			}
	}
}
