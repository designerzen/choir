import { registerSink, renderWorker } from "./live.js"
import {
	CHOIR_DEFAULTS,
	choirProcessorConfig,
	loadChoirAir,
	sanitiseChoirSettings,
	toProcessorSettings,
	type ChoirSettings
} from "./models.ts"
import registerChoirProcessor from "./processor.js"

export const CHOIR_PROCESSOR_NAME = "harmoneasy-choir"
export const EVENT_CHOIR_CONFIG = "configurationchange"

const workletRegistrations = new WeakMap<BaseAudioContext, Promise<void>>()

export function loadChoirWorklet(
	context: BaseAudioContext,
	processorName = CHOIR_PROCESSOR_NAME
): Promise<void> {
	const existing = workletRegistrations.get(context)
	if (existing) {
		return existing
	}
	const config = JSON.stringify(choirProcessorConfig(processorName))
	const code = `(${registerChoirProcessor.toString()})(${config});
		(${registerSink.toString()})(${JSON.stringify(processorName + "-sink")})`
	const blobUrl = URL.createObjectURL(new Blob([code], { type: "application/javascript" }))
	const promise = Promise.resolve()
		.then(() => context.audioWorklet.addModule(blobUrl))
		.catch((error) => {
			workletRegistrations.delete(context)
			throw error
		})
		.finally(() => URL.revokeObjectURL(blobUrl))
	workletRegistrations.set(context, promise)
	return promise
}

function clamp(value: number, min: number, max: number): number {
	return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min
}

/**
 * Self-contained Web Audio engine for the physically modelled choir AudioWorklet + WASM DSP.
 * Zero external dependencies — usable directly in any browser app or inside AudioBus / HarmonEASY.
 */
export class ChoirEngine extends EventTarget {
	readonly context: BaseAudioContext
	readonly output: GainNode
	private settings: ChoirSettings
	private node?: AudioWorkletNode
	private worker?: Worker
	private abortStartup?: () => void
	private voices = 0
	private underruns = 0

	/** Live queue diagnostics. Offline contexts and the direct fallback have no queue. */
	get performance() {
		return {
			buffered: Boolean(this.worker && this.node),
			voices: this.voices,
			underruns: this.underruns
		}
	}
	private loading?: Promise<void>
	private pending: Record<string, unknown>[] = []
	private destroyed = false

	constructor(
		audioContext: BaseAudioContext,
		destination?: AudioNode,
		initial: Partial<ChoirSettings> = {}
	) {
		super()
		this.context = audioContext
		this.settings = sanitiseChoirSettings(initial, CHOIR_DEFAULTS)
		this.output = this.context.createGain()
		if (destination) {
			this.output.connect(destination)
		}
	}

	get options(): ChoirSettings {
		return { ...this.settings }
	}

	get isReady(): boolean {
		return Boolean(this.node) && !this.destroyed
	}

	configure(patch: Partial<ChoirSettings>): void {
		this.settings = sanitiseChoirSettings(patch, this.settings)
		this.node?.port.postMessage({
			type: "settings",
			value: toProcessorSettings(this.settings)
		})
		this.dispatchEvent(new Event(EVENT_CHOIR_CONFIG))
	}

	async initialize(): Promise<void> {
		if (this.destroyed || this.node) {
			return
		}
		return (this.loading ??= this.load()
			.catch((error) => {
				this.worker?.terminate()
				this.worker = undefined
				this.pending = []
				throw error
			})
			.finally(() => {
				this.loading = undefined
			}))
	}

	private async load(): Promise<void> {
		const [air] = await Promise.all([loadChoirAir(), loadChoirWorklet(this.context)])
		if (this.destroyed) {
			return
		}
		// Keep offline rendering synchronous. Real-time contexts can prepare
		// audio ahead of the hardware deadline on a dedicated thread.
		const link =
			this.context instanceof AudioContext && typeof Worker !== "undefined"
				? await this.startWorker(air)
				: undefined
		if (this.destroyed) {
			link?.close()
			return
		}
		const events = this.pending.splice(0)
		const settings = toProcessorSettings(this.settings)
		this.node = new AudioWorkletNode(
			this.context,
			CHOIR_PROCESSOR_NAME + (link ? "-sink" : ""),
			{
				numberOfInputs: 0,
				numberOfOutputs: 1,
				outputChannelCount: [2],
				processorOptions: link ? {} : { air, settings, events }
			}
		)
		if (link) {
			this.node.port.onmessage = ({ data }) => {
				this.underruns = data.missed
			}
			this.node.port.postMessage({ type: "connect", link }, [link])
			this.node.port.postMessage({ type: "settings", value: settings })
			for (const event of events) this.node.port.postMessage(event)
		}
		this.node.connect(this.output)
	}

	private async startWorker(air: WebAssembly.Module): Promise<MessagePort | undefined> {
		const config = JSON.stringify(choirProcessorConfig(CHOIR_PROCESSOR_NAME))
		const code = `(${renderWorker.toString()})(${registerChoirProcessor.toString()},${config})`
		const url = URL.createObjectURL(new Blob([code], { type: "application/javascript" }))
		const channel = new MessageChannel()
		try {
			const worker = (this.worker = new Worker(url))
			await new Promise<void>((resolve, reject) => {
				const timer = setTimeout(
					() => reject(new Error("Choir worker startup timed out")),
					5000
				)
				this.abortStartup = () => {
					clearTimeout(timer)
					reject(new Error("Choir destroyed"))
				}
				worker.onmessage = ({ data }) => {
					if (data === "ready") {
						clearTimeout(timer)
						resolve()
					} else this.voices = data.voices
				}
				worker.onerror = (event) => {
					clearTimeout(timer)
					reject(event)
				}
				worker.postMessage(
					{
						air,
						rate: this.context.sampleRate,
						link: channel.port2,
						settings: toProcessorSettings(this.settings)
					},
					[channel.port2]
				)
			})
			return channel.port1
		} catch {
			// Restrictive CSPs can permit AudioWorklet but reject blob workers.
			this.worker?.terminate()
			this.worker = undefined
			channel.port1.close()
			return undefined
		} finally {
			this.abortStartup = undefined
			URL.revokeObjectURL(url)
		}
	}

	private post(event: Record<string, unknown>): Promise<void> | void {
		if (this.destroyed) {
			return
		}
		if (this.node) {
			this.node.port.postMessage(event)
		} else {
			this.pending.push(event)
			return this.initialize()
		}
	}

	private resolveTime(at?: number): number {
		return Math.max(this.context.currentTime, Number.isFinite(at) ? at! : 0)
	}

	noteOn(number: number, velocity = 100, channel = 0, at?: number): Promise<void> | void {
		if (!Number.isInteger(number) || number < 0 || number > 127) {
			return
		}
		if (this.context instanceof AudioContext && this.context.state === "suspended") {
			void this.context.resume()
		}
		const vel = clamp(velocity, 0, 127) / 127
		if (vel <= 0) {
			return this.noteOff(number, channel, at)
		}
		return this.post({
			type: "on",
			channel: Math.round(clamp(channel, 0, 15)),
			number,
			velocity: vel,
			time: this.resolveTime(at)
		})
	}

	noteOff(number: number, channel = 0, at?: number): Promise<void> | void {
		if (!Number.isInteger(number) || number < 0 || number > 127) {
			return
		}
		return this.post({
			type: "off",
			channel: Math.round(clamp(channel, 0, 15)),
			number,
			velocity: 0,
			time: this.resolveTime(at)
		})
	}

	controlChange(number: number, value: number, channel = 0, at?: number): Promise<void> | void {
		if (![1, 2, 7, 11, 64, 120, 121, 123].includes(number)) {
			return
		}
		return this.post({
			type: "cc",
			channel: Math.round(clamp(channel, 0, 15)),
			number,
			value: clamp(value, 0, 127) / 127,
			time: this.resolveTime(at)
		})
	}

	pitchBend(value: number, channel = 0, at?: number): Promise<void> | void {
		return this.post({
			type: "bend",
			channel: Math.round(clamp(channel, 0, 15)),
			number: 0,
			value: (clamp(value, 0, 16383) - 8192) / 4096,
			time: this.resolveTime(at)
		})
	}

	channelPressure(value: number, channel = 0, at?: number): Promise<void> | void {
		return this.post({
			type: "pressure",
			channel: Math.round(clamp(channel, 0, 15)),
			number: 0,
			value: clamp(value, 0, 127) / 127,
			time: this.resolveTime(at)
		})
	}

	polyPressure(number: number, value: number, channel = 0, at?: number): Promise<void> | void {
		return this.post({
			type: "poly",
			channel: Math.round(clamp(channel, 0, 15)),
			number,
			value: clamp(value, 0, 127) / 127,
			time: this.resolveTime(at)
		})
	}

	allNotesOff(): void {
		this.pending = []
		this.node?.port.postMessage({ type: "panic" })
	}

	/** Schedules a four-part I–IV–V7–I cadence in F across basses, tenors, altos and sopranos. */
	async singCadence(beatSeconds = 1.5, velocity = 78, channel = 15): Promise<void> {
		if (this.context instanceof AudioContext && this.context.state === "suspended") {
			await this.context.resume()
		}
		await this.initialize()
		const start = this.context.currentTime + 0.05
		const chords = [
			[41, 60, 65, 69],
			[46, 58, 65, 74],
			[48, 58, 64, 72],
			[41, 57, 65, 72]
		]
		for (const [bar, chord] of chords.entries()) {
			for (const note of chord) {
				this.noteOn(note, velocity, channel, start + bar * beatSeconds)
				this.noteOff(note, channel, start + (bar + 1) * beatSeconds)
			}
		}
	}

	destroy(): void {
		if (this.destroyed) {
			return
		}
		this.destroyed = true
		this.abortStartup?.()
		this.voices = 0
		this.worker?.terminate()
		this.worker = undefined
		this.pending = []
		this.node?.port.postMessage({ type: "destroy" })
		this.node?.disconnect()
		this.node?.port.close()
		this.node = undefined
		this.output.disconnect()
	}
}