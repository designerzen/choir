// Self-contained functions serialized into the browser's two audio realms.
// Only the worker runs the physical model. The worklet recycles a bounded
// number of stereo packets without blocking, timers or SharedArrayBuffer.
export function registerSink(name) {
	const packets = 8
	class Sink extends AudioWorkletProcessor {
		constructor() {
			super()
			this.ready = []
			this.free = []
			this.offset = 0
			this.running = false
			this.missed = 0
			this.serial = 0
			this.awake = false
			this.depth = packets
			this.frames = 256 * Math.max(1, Math.round(sampleRate / 48000))
			for (let i = 0; i < this.depth; i++) this.free.push(new Float32Array(2 * this.frames))
			this.port.onmessage = ({ data }) => {
				if (data.type === "destroy") {
					this.done = true
					this.link?.close()
				} else if (data.type === "connect") {
					this.link = data.link
					this.link.onmessage = ({ data }) => {
						const { samples, idle, serial } = data
						// A newly arrived note supersedes an older sleep request.
						if (idle && serial === this.serial) {
							this.awake = false
							this.free.push(samples)
						} else this.ready.push(samples)
						if (
							!this.running &&
							this.ready.length &&
							this.ready.length + this.free.length === packets
						)
							this.running = true
					}
				} else {
					if (data.type === "settings") this.singers = data.value.singers
					if (data.type === "on" || data.type === "panic") {
						this.serial++
						if (!this.awake && this.free.length === packets) {
							this.running = false
							this.depth = this.singers >= 6 ? packets : 3
						}
						this.awake = true
					}
					this.link.postMessage(data)
				}
			}
		}
		send(samples, ahead) {
			this.link.postMessage(
				{ samples, serial: this.serial, time: currentTime + ahead / sampleRate },
				[samples.buffer]
			)
		}
		process(_, outputs) {
			if (this.done) return false
			// Dispatch after the whole batch of simultaneous MIDI messages.
			// When the hall is silent, park every packet instead of polling.
			if (this.awake) {
				while (packets - this.free.length < this.depth) {
					const ahead = (packets - this.free.length) * this.frames
					this.send(this.free.pop(), ahead)
				}
			}
			if (!this.running) return true
			const [left, right] = outputs[0]
			for (let i = 0; i < left.length; i++) {
				if (!this.ready.length) {
					if (this.awake) this.port.postMessage({ missed: ++this.missed })
					this.running = false
					break
				}
				const samples = this.ready[0]
				left[i] = samples[this.offset]
				right[i] = samples[this.frames + this.offset]
				if (++this.offset === this.frames) {
					this.offset = 0
					const packet = this.ready.shift()
					if (this.awake) this.send(packet, i + 1 + (this.depth - 1) * this.frames)
					else this.free.push(packet)
				}
			}
			return true
		}
	}
	registerProcessor(name, Sink)
}

export function renderWorker(register, config) {
	// The audio clock comes from the worklet, including across suspension.
	self.AudioWorkletProcessor = class {
		constructor() {
			this.port = {}
		}
	}
	self.onmessage = ({ data: { air, rate, link, settings } }) => {
		self.sampleRate = rate
		self.currentTime = 0
		let Processor
		self.registerProcessor = (_, ctor) => {
			Processor = ctor
		}
		register(config)
		const current = new Processor({ processorOptions: { air, settings } })
		let voices = 0
		link.onmessage = ({ data }) => {
			if (!data.samples) {
				current.port.onmessage({ data })
				return
			}
			const { samples, time } = data
			const n = samples.length / 2
			self.currentTime = time
			samples.fill(0)
			const idle = current.idle && !current.queue.length
			if (!idle) {
				current.process([], [[samples.subarray(0, n), samples.subarray(n)]])
			}
			let count = 0
			for (const singer of current.singers) if (singer.active) count++
			if (count !== voices) {
				voices = count
				self.postMessage({ voices })
			}
			link.postMessage({ samples, idle, serial: data.serial }, [samples.buffer])
		}
		self.postMessage("ready")
	}
}