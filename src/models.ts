import { gestures, weights } from "./performance.ts"
import { profiles } from "./profiles.ts"
import { CHOIR_NOSE, CHOIR_VOICES, CHOIR_VOWELS } from "./voices.ts"

/** Who sings. Mixed, Women and Men give each note to the section whose range it falls in. */
export const CHOIR_ENSEMBLES = [
	"Mixed",
	"Women",
	"Men",
	"Sopranos",
	"Altos",
	"Tenors",
	"Basses"
] as const
export type ChoirEnsemble = (typeof CHOIR_ENSEMBLES)[number]

/** Initial vowel, nasal, lateral, aspirate or glide before the selected vowel. */
export const CHOIR_ONSETS = ["Open", "M", "N", "L", "H", "W", "Y"] as const
export type ChoirOnset = (typeof CHOIR_ONSETS)[number]

export { CHOIR_VOWELS }

/** Label, minimum, maximum and step for each acoustic control. */
export const CHOIR_CONTROLS = {
	singers: ["Singers on each note", 1, 12, 1],
	vowel: ["Vowel, from Oo to Ee (%)", 0, 100, 1],
	hum: ["Closed lips (%)", 0, 100, 1],
	support: ["Breath support (%)", 20, 150, 1],
	breathiness: ["Breathiness (%)", 0, 100, 1],
	ring: ["Soloist's ring (%)", 0, 100, 1],
	vibratoDepth: ["Vibrato depth (cents)", 0, 120, 1],
	vibratoRate: ["Vibrato speed (%)", 60, 140, 1],
	scatter: ["Human scatter (%)", 0, 200, 1],
	attack: ["Attack (ms)", 20, 800, 1],
	release: ["Release (ms)", 40, 1500, 1],
	glide: ["Legato speed (%)", 20, 300, 1],
	tune: ["Tuning (cents)", -100, 100, 1],
	reverb: ["Hall (%)", 0, 100, 1],
	hall: ["Hall decay (s)", 0.4, 6, 0.1],
	volume: ["Volume (%)", 0, 100, 1]
} as const

export type ChoirKnob = keyof typeof CHOIR_CONTROLS
export const CHOIR_KNOBS = Object.keys(CHOIR_CONTROLS) as ChoirKnob[]

export type ChoirStyle = Partial<Record<ChoirKnob, number>> & { onset?: ChoirOnset }

/** Ways of singing; whoever sings, the vowel, tuning and volume keep their value. */
export const CHOIR_STYLES: Record<string, ChoirStyle> = {
	Chamber: {
		singers: 4,
		hum: 0,
		support: 90,
		breathiness: 20,
		ring: 25,
		vibratoDepth: 14,
		scatter: 80,
		attack: 80,
		release: 160,
		reverb: 22,
		hall: 1.6,
		onset: "Open"
	},
	Cathedral: {
		singers: 7,
		hum: 0,
		support: 100,
		breathiness: 25,
		ring: 30,
		vibratoDepth: 22,
		scatter: 110,
		attack: 150,
		release: 260,
		reverb: 60,
		hall: 4.2,
		onset: "Open"
	},
	Opera: {
		singers: 7,
		hum: 0,
		support: 135,
		breathiness: 5,
		ring: 90,
		vibratoDepth: 70,
		scatter: 120,
		attack: 70,
		release: 180,
		reverb: 30,
		hall: 1.8,
		onset: "Open"
	},
	Whispered: {
		singers: 8,
		hum: 0,
		support: 60,
		breathiness: 85,
		ring: 0,
		vibratoDepth: 8,
		scatter: 100,
		attack: 260,
		release: 420,
		reverb: 45,
		hall: 3,
		onset: "Open"
	},
	Humming: {
		singers: 6,
		hum: 100,
		support: 100,
		breathiness: 15,
		ring: 20,
		vibratoDepth: 12,
		scatter: 100,
		attack: 140,
		release: 260,
		reverb: 35,
		hall: 2.4,
		onset: "Open"
	},
	Soloists: {
		singers: 1,
		hum: 0,
		support: 105,
		breathiness: 15,
		ring: 70,
		vibratoDepth: 50,
		scatter: 60,
		attack: 70,
		release: 150,
		reverb: 28,
		hall: 2,
		onset: "Open"
	},
	Gregorian: {
		singers: 6,
		hum: 0,
		support: 88,
		breathiness: 22,
		ring: 20,
		vibratoDepth: 6,
		scatter: 75,
		attack: 130,
		release: 240,
		reverb: 68,
		hall: 4.8,
		onset: "Open"
	},
	Renaissance: {
		singers: 4,
		hum: 0,
		support: 92,
		breathiness: 14,
		ring: 38,
		vibratoDepth: 8,
		scatter: 65,
		attack: 75,
		release: 160,
		reverb: 42,
		hall: 2.8,
		onset: "Open"
	},
	Baroque: {
		singers: 4,
		hum: 0,
		support: 98,
		breathiness: 12,
		ring: 45,
		vibratoDepth: 16,
		scatter: 75,
		attack: 55,
		release: 130,
		reverb: 30,
		hall: 2.0,
		onset: "Open"
	},
	Gospel: {
		singers: 8,
		hum: 0,
		support: 130,
		breathiness: 12,
		ring: 75,
		vibratoDepth: 48,
		scatter: 135,
		attack: 50,
		release: 140,
		reverb: 32,
		hall: 1.9,
		onset: "Open"
	},
	Barbershop: {
		singers: 1,
		hum: 0,
		support: 108,
		breathiness: 10,
		ring: 62,
		vibratoDepth: 12,
		scatter: 40,
		attack: 45,
		release: 120,
		reverb: 14,
		hall: 1.0,
		onset: "Open"
	},
	Cinematic: {
		singers: 12,
		hum: 0,
		support: 135,
		breathiness: 18,
		ring: 65,
		vibratoDepth: 34,
		scatter: 130,
		attack: 140,
		release: 320,
		reverb: 65,
		hall: 4.5,
		onset: "Open"
	},
	Ethereal: {
		singers: 8,
		hum: 15,
		support: 72,
		breathiness: 55,
		ring: 10,
		vibratoDepth: 16,
		scatter: 115,
		attack: 280,
		release: 520,
		reverb: 74,
		hall: 5.2,
		onset: "H"
	},
	Lullaby: {
		singers: 3,
		hum: 25,
		support: 68,
		breathiness: 35,
		ring: 12,
		vibratoDepth: 14,
		scatter: 70,
		attack: 160,
		release: 300,
		reverb: 26,
		hall: 1.7,
		onset: "M"
	},
	Folk: {
		singers: 3,
		hum: 0,
		support: 100,
		breathiness: 18,
		ring: 32,
		vibratoDepth: 18,
		scatter: 95,
		attack: 55,
		release: 130,
		reverb: 12,
		hall: 0.9,
		onset: "Open"
	},
	"Studio Dry": {
		singers: 1,
		hum: 0,
		support: 100,
		breathiness: 16,
		ring: 35,
		vibratoDepth: 20,
		scatter: 50,
		attack: 60,
		release: 130,
		reverb: 0,
		hall: 0.4,
		onset: "Open"
	}
}

export const CHOIR_ENGINES = ["Physical", "Organic", "Hybrid"] as const
export type ChoirMode = (typeof CHOIR_ENGINES)[number]
export const CHOIR_PHRASES = [
	"Off",
	"Lah Leh Lee Loh Loo",
	"Mah Nah Yah",
	"Hah-ee Loh-oo",
	"Wee Ah Loh"
] as const

/** One initial consonant and one or two vowels per chord, e.g. Lah-ee. */
export function parseSyllables(text: string) {
	const result = []
	for (const word of text.trim().toLowerCase().split(/\s+/)) {
		const match = /^([mnlhwy]?)(oo|oh|ah|eh|ee)(?:-(oo|oh|ah|eh|ee))?$/.exec(word)
		if (!match) return []
		const vowel = (v: string) => CHOIR_VOWELS.findIndex((name) => name.toLowerCase() === v)
		result.push({
			onset: match[1].toUpperCase() || "Open",
			from: vowel(match[2]),
			to: vowel(match[3] ?? match[2])
		})
	}
	return result
}

export interface ChoirSettings {
	mode: ChoirMode
	phrase: string
	ensemble: ChoirEnsemble
	onset: ChoirOnset
	singers: number
	vowel: number
	hum: number
	support: number
	breathiness: number
	ring: number
	vibratoDepth: number
	vibratoRate: number
	scatter: number
	attack: number
	release: number
	glide: number
	tune: number
	reverb: number
	hall: number
	volume: number
	/** Per-section (S, A, T, B) bitmasks of muted individual singers (bit i = singer i). */
	muted?: [number, number, number, number]
}

export const CHOIR_DEFAULTS: ChoirSettings = {
	mode: "Hybrid",
	phrase: "Off",
	ensemble: CHOIR_ENSEMBLES[0],
	onset: CHOIR_ONSETS[0],
	singers: 6,
	vowel: 50,
	hum: 0,
	support: 100,
	breathiness: 25,
	ring: 30,
	vibratoDepth: 22,
	vibratoRate: 100,
	scatter: 100,
	attack: 90,
	release: 180,
	glide: 100,
	tune: 0,
	reverb: 35,
	hall: 2.4,
	volume: 75
}

/** Settings in the units of the model, as the processor reads them. */
export interface ChoirProcessorSettings {
	mode?: ChoirMode
	sequence?: ReturnType<typeof parseSyllables>
	ensemble: ChoirEnsemble
	onset: ChoirOnset
	/** Singers on each note, as long as there are enough to go round. */
	singers: number
	/** Place among `CHOIR_VOWELS`, which may fall between two. */
	vowel: number
	/** Lips closing, 0 to 1. */
	hum: number
	/** Peak deviation in semitones. */
	vibrato: number
	/** Speed against each singer's own. */
	vibratoRate: number
	/** How far singers stray in pitch, time, vowel and strength; 1 is a good choir. */
	scatter: number
	breathiness: number
	/** Lung pressure beyond the threshold of sound, against a full voice. */
	support: number
	/** Narrowing of the tube above the folds, which gives a soloist's ring. */
	ring: number
	attack: number
	release: number
	/** Speed of the slide between two notes of one singer. */
	glide: number
	consonantTime: number
	/** Semitones. */
	tune: number
	/** Seconds for the hall to die away by 60 dB. */
	hall: number
	reverb: number
	volume: number
	/** Per-section (S, A, T, B) bitmasks of muted individual singers. */
	muted?: [number, number, number, number]
}

function clamp(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback
	}
	return Math.max(min, Math.min(max, value))
}

export function sanitiseChoirSettings(
	patch: Partial<ChoirSettings> | Record<string, unknown>,
	current: ChoirSettings = CHOIR_DEFAULTS
): ChoirSettings {
	const next: ChoirSettings = { ...current }
	if (CHOIR_ENGINES.some((name) => name === patch.mode)) next.mode = patch.mode as ChoirMode
	if (
		typeof patch.phrase === "string" &&
		patch.phrase.length <= 256 &&
		(patch.phrase === "Off" || parseSyllables(patch.phrase).length)
	)
		next.phrase = patch.phrase
	if (CHOIR_ENSEMBLES.some((name) => name === patch.ensemble)) {
		next.ensemble = patch.ensemble as ChoirEnsemble
	}
	if (CHOIR_ONSETS.some((name) => name === patch.onset)) {
		next.onset = patch.onset as ChoirOnset
	}
	for (const key of CHOIR_KNOBS) {
		const [, min, max] = CHOIR_CONTROLS[key]
		next[key] = clamp(patch[key], current[key], min, max)
	}
	next.singers = Math.round(next.singers)
	if (
		Array.isArray(patch.muted) &&
		patch.muted.length === 4 &&
		patch.muted.every((m) => typeof m === "number" && Number.isFinite(m))
	) {
		next.muted = [
			patch.muted[0] >>> 0,
			patch.muted[1] >>> 0,
			patch.muted[2] >>> 0,
			patch.muted[3] >>> 0
		]
	}
	return next
}

export function toProcessorSettings(s: ChoirSettings): ChoirProcessorSettings {
	return {
		mode: s.mode,
		sequence: parseSyllables(s.phrase),
		ensemble: s.ensemble,
		onset: s.onset,
		singers: s.singers,
		vowel: (s.vowel / 100) * (CHOIR_VOWELS.length - 1),
		hum: s.hum / 100,
		vibrato: s.vibratoDepth / 100,
		vibratoRate: s.vibratoRate / 100,
		scatter: s.scatter / 100,
		breathiness: s.breathiness / 100,
		support: s.support / 100,
		ring: s.ring / 100,
		attack: s.attack / 1000,
		release: s.release / 1000,
		glide: s.glide / 100,
		consonantTime: 0.07,
		tune: s.tune / 100,
		hall: s.hall,
		reverb: s.reverb / 100,
		volume: s.volume / 42,
		muted: s.muted
	}
}

export function matchChoirStyle(settings: ChoirSettings): string | undefined {
	const match = Object.entries(CHOIR_STYLES).find(([, values]) =>
		Object.entries(values).every(
			([key, value]) => settings[key as keyof ChoirSettings] === value
		)
	)
	return match?.[0]
}

export function matchChoirVowel(vowelPercent: number): string | undefined {
	const index = (vowelPercent / 100) * (CHOIR_VOWELS.length - 1)
	return Number.isInteger(index) ? CHOIR_VOWELS[index] : undefined
}

/** The bodies the processor is registered with; the seed keeps the same people in the choir. */
export const choirProcessorConfig = (name: string) => ({
	name,
	voices: CHOIR_VOICES,
	profiles,
	gestures,
	weights,
	nose: CHOIR_NOSE,
	vowels: CHOIR_VOWELS.length,
	seed: 1729
})

// Bundlers only emit assets whose URL is written out in full.
const url = new URL("./air.wasm", import.meta.url)
let air: Promise<WebAssembly.Module> | undefined

/** Download and compile the wave model once; a failed download can be tried again. */
export function loadChoirAir(): Promise<WebAssembly.Module> {
	air ??= fetch(url)
		.then((response) => {
			if (!response.ok) {
				throw new Error(`Choir model: HTTP ${response.status}`)
			}
			return response.arrayBuffer()
		})
		.then((bytes) => WebAssembly.compile(bytes))
		.catch((error) => {
			air = undefined
			throw error
		})
	return air
}