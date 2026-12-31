import { afterEach, expect, it, vi } from "vitest"
import { registerSink } from "../src/live.js"

afterEach(() => vi.unstubAllGlobals())

function setup(singers: number) {
	let Sink: any
	const diagnostics: unknown[] = []
	const pending: any[] = []
	vi.stubGlobal(
		"AudioWorkletProcessor",
		class {
			port = { postMessage: (msg: unknown) => diagnostics.push(msg) }
		}
	)
	vi.stubGlobal("registerProcessor", (_: string, type: unknown) => {
		Sink = type
	})
	vi.stubGlobal("sampleRate", 48000)
	vi.stubGlobal("currentTime", 0)
	registerSink("test")
	const sink = new Sink()
	const send = (data: unknown) => sink.port.onmessage({ data })
	const link: any = {
		postMessage: (packet: any) => {
			if (packet.samples) pending.push(packet)
		},
		close: vi.fn()
	}
	send({ type: "connect", link })
	send({ type: "settings", value: { singers } })
	const pull = () => {
		const out = [new Float32Array(128), new Float32Array(128)]
		sink.process([], [out])
		return out
	}
	const answer = (idle = false) => {
		const data = pending.shift()
		data.samples.fill(0.25, 0, 256)
		data.samples.fill(-0.25, 256)
		link.onmessage({ data: { ...data, idle } })
	}
	return { send, pull, answer, pending, diagnostics, link }
}

it("buffers a full choir and recovers after an underrun", () => {
	const { send, pull, answer, pending, diagnostics } = setup(12)
	send({ type: "on" })
	pull()
	expect(pending).toHaveLength(8)
	for (let i = 0; i < 7; i++) answer()
	expect(pull()[0][0]).toBe(0)
	answer()
	for (let i = 0; i < 16; i++) {
		const [l, r] = pull()
		expect(l[0]).toBe(0.25)
		expect(r[127]).toBe(-0.25)
	}
	pull()
	expect(diagnostics).toEqual([{ missed: 1 }])
	while (pending.length) answer()
	expect(pull()[0][0]).toBe(0.25)
})

it("parks idle buffers, then restarts without losing notes to stale sleep replies", () => {
	const { send, pull, answer, pending, diagnostics, link } = setup(1)
	send({ type: "on" })
	pull()
	expect(pending).toHaveLength(3)
	while (pending.length) answer(true)
	pull()
	expect(pending).toHaveLength(0)
	send({ type: "on" })
	pull()
	send({ type: "on" })
	while (pending.length) answer(true)
	for (let i = 0; i < 6; i++) pull()
	expect(pending).toHaveLength(3)
	expect(diagnostics).toEqual([])
	send({ type: "destroy" })
	expect(link.close).toHaveBeenCalledOnce()
})