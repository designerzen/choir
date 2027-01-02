import type { ChoirEnsemble } from "../index.ts"

export interface SongStep {
	/** MIDI note numbers sounded together (SATB or unison). */
	notes: number[]
	/** Duration in beats. */
	beats: number
	/** Optional velocity (default 84). */
	velocity?: number
}

export interface ChoirSong {
	id: string
	title: string
	composer: string
	bpm: number
	style: string
	ensemble?: ChoirEnsemble
	vowel?: number
	phrase?: string
	steps: SongStep[]
}

/**
 * Recognisable public-domain choral pieces and melodies arranged for
 * human A/B listening tests across engines and vocal styles.
 */
export const CHOIR_SONGS: ChoirSong[] = [
	{
		id: "ode-to-joy",
		title: "Ode to Joy",
		composer: "Beethoven (Symphony No. 9)",
		bpm: 108,
		style: "Opera",
		ensemble: "Mixed",
		vowel: 50,
		phrase: "Lah Leh Lee Loh Loo",
		steps: [
			{ notes: [50, 57, 62, 66], beats: 1 }, // D: F#
			{ notes: [50, 57, 62, 66], beats: 1 }, // D: F#
			{ notes: [50, 59, 62, 67], beats: 1 }, // G/D: G
			{ notes: [50, 57, 62, 69], beats: 1 }, // D: A
			{ notes: [50, 57, 62, 69], beats: 1 }, // D: A
			{ notes: [45, 57, 61, 67], beats: 1 }, // A7: G
			{ notes: [50, 57, 62, 66], beats: 1 }, // D: F#
			{ notes: [45, 57, 61, 64], beats: 1 }, // A: E
			{ notes: [50, 57, 62, 62], beats: 1 }, // D: D
			{ notes: [50, 57, 62, 62], beats: 1 }, // D: D
			{ notes: [45, 57, 61, 64], beats: 1 }, // A: E
			{ notes: [50, 57, 62, 66], beats: 1 }, // D: F#
			{ notes: [50, 57, 62, 66], beats: 1.5 }, // D: F#.
			{ notes: [45, 57, 61, 64], beats: 0.5 }, // A: E
			{ notes: [45, 57, 61, 64], beats: 2 } // A: E
		]
	},
	{
		id: "ave-verum",
		title: "Ave Verum Corpus",
		composer: "Mozart (K. 618)",
		bpm: 64,
		style: "Cathedral",
		ensemble: "Mixed",
		vowel: 48,
		phrase: "Mah Nah Yah",
		steps: [
			{ notes: [50, 57, 62, 69], beats: 2, velocity: 74 }, // D
			{ notes: [50, 57, 62, 66], beats: 2, velocity: 72 }, // D
			{ notes: [49, 57, 64, 67], beats: 2, velocity: 76 }, // A7/C#
			{ notes: [50, 57, 62, 66], beats: 2, velocity: 72 }, // D
			{ notes: [47, 57, 62, 66], beats: 2, velocity: 78 }, // Bm7
			{ notes: [45, 57, 61, 64], beats: 2, velocity: 74 }, // A
			{ notes: [43, 55, 59, 62], beats: 2, velocity: 76 }, // G
			{ notes: [45, 55, 61, 64], beats: 2, velocity: 74 }, // A7
			{ notes: [50, 57, 62, 66], beats: 4, velocity: 70 } // D
		]
	},
	{
		id: "amazing-grace",
		title: "Amazing Grace",
		composer: "Traditional Hymn",
		bpm: 76,
		style: "Gospel",
		ensemble: "Mixed",
		vowel: 50,
		phrase: "Hah-ee Loh-oo",
		steps: [
			{ notes: [43, 55, 59, 62], beats: 1 }, // G: D
			{ notes: [43, 55, 59, 67], beats: 2 }, // G: G
			{ notes: [43, 55, 62, 71], beats: 0.5 }, // G: B
			{ notes: [43, 55, 62, 67], beats: 0.5 }, // G: G
			{ notes: [43, 55, 62, 71], beats: 2 }, // G: B
			{ notes: [45, 57, 62, 69], beats: 1 }, // D7: A
			{ notes: [43, 55, 59, 67], beats: 2 }, // G: G
			{ notes: [48, 55, 60, 64], beats: 1 }, // C: E
			{ notes: [43, 55, 59, 62], beats: 2 }, // G: D
			{ notes: [43, 55, 59, 62], beats: 1 }, // G: D
			{ notes: [43, 55, 59, 67], beats: 2 }, // G: G
			{ notes: [43, 55, 62, 71], beats: 0.5 }, // G: B
			{ notes: [43, 55, 62, 67], beats: 0.5 }, // G: G
			{ notes: [43, 55, 62, 71], beats: 2 }, // G: B
			{ notes: [45, 57, 62, 69], beats: 1 }, // D7: A
			{ notes: [50, 57, 66, 74], beats: 3 } // D: D
		]
	},
	{
		id: "greensleeves",
		title: "Greensleeves",
		composer: "Traditional English",
		bpm: 92,
		style: "Renaissance",
		ensemble: "Mixed",
		vowel: 55,
		phrase: "Wee Ah Loh",
		steps: [
			{ notes: [45, 52, 57, 69], beats: 1 }, // Am: A
			{ notes: [45, 52, 60, 72], beats: 2 }, // Am: C
			{ notes: [43, 55, 59, 74], beats: 1 }, // G: D
			{ notes: [43, 55, 59, 76], beats: 1.5 }, // G: E
			{ notes: [43, 55, 62, 77], beats: 0.5 }, // G: F
			{ notes: [43, 55, 59, 76], beats: 1 }, // G: E
			{ notes: [43, 55, 59, 74], beats: 2 }, // G: D
			{ notes: [47, 55, 62, 71], beats: 1 }, // G/B: B
			{ notes: [43, 55, 59, 67], beats: 1.5 }, // G: G
			{ notes: [45, 52, 57, 69], beats: 0.5 }, // Am: A
			{ notes: [43, 55, 59, 71], beats: 1 }, // G: B
			{ notes: [45, 52, 60, 72], beats: 2 }, // Am: C
			{ notes: [45, 52, 57, 69], beats: 1 }, // Am: A
			{ notes: [40, 52, 56, 68], beats: 2 }, // E: G#
			{ notes: [45, 52, 57, 69], beats: 3 } // Am: A
		]
	},
	{
		id: "canon-in-d",
		title: "Canon in D",
		composer: "Pachelbel",
		bpm: 72,
		style: "Baroque",
		ensemble: "Mixed",
		vowel: 50,
		phrase: "Off",
		steps: [
			{ notes: [50, 57, 62, 66], beats: 2 }, // D
			{ notes: [45, 57, 61, 64], beats: 2 }, // A
			{ notes: [47, 54, 59, 62], beats: 2 }, // Bm
			{ notes: [42, 54, 57, 61], beats: 2 }, // F#m
			{ notes: [43, 55, 59, 62], beats: 2 }, // G
			{ notes: [50, 54, 57, 62], beats: 2 }, // D
			{ notes: [43, 55, 59, 67], beats: 2 }, // G
			{ notes: [45, 55, 61, 64], beats: 2 }, // A7
			{ notes: [50, 57, 62, 66], beats: 4 } // D
		]
	},
	{
		id: "lacrimosa",
		title: "Lacrimosa (Opening)",
		composer: "Mozart (Requiem, K. 626)",
		bpm: 56,
		style: "Cathedral",
		ensemble: "Mixed",
		vowel: 42,
		phrase: "Off",
		steps: [
			{ notes: [50, 57, 62, 65], beats: 1.5, velocity: 68 }, // Dm
			{ notes: [50, 57, 61, 64], beats: 1.5, velocity: 74 }, // A/D
			{ notes: [50, 57, 62, 65], beats: 1.5, velocity: 78 }, // Dm
			{ notes: [46, 58, 62, 67], beats: 1.5, velocity: 82 }, // Gm/Bb
			{ notes: [45, 57, 64, 69], beats: 1.5, velocity: 88 }, // A
			{ notes: [46, 58, 65, 70], beats: 1.5, velocity: 92 }, // Bb
			{ notes: [45, 57, 61, 69], beats: 3, velocity: 84 }, // A
			{ notes: [50, 57, 62, 65], beats: 3, velocity: 70 } // Dm
		]
	},
	{
		id: "silent-night",
		title: "Silent Night",
		composer: "Franz Xaver Gruber",
		bpm: 66,
		style: "Lullaby",
		ensemble: "Mixed",
		vowel: 35,
		phrase: "Mah Nah Yah",
		steps: [
			{ notes: [48, 55, 60, 67], beats: 1.5, velocity: 72 }, // C: G
			{ notes: [48, 55, 60, 69], beats: 0.5, velocity: 72 }, // C: A
			{ notes: [48, 55, 60, 67], beats: 1, velocity: 70 }, // C: G
			{ notes: [48, 55, 60, 64], beats: 3, velocity: 68 }, // C: E
			{ notes: [48, 55, 60, 67], beats: 1.5, velocity: 72 }, // C: G
			{ notes: [48, 55, 60, 69], beats: 0.5, velocity: 72 }, // C: A
			{ notes: [48, 55, 60, 67], beats: 1, velocity: 70 }, // C: G
			{ notes: [48, 55, 60, 64], beats: 3, velocity: 68 }, // C: E
			{ notes: [43, 55, 59, 74], beats: 2, velocity: 78 }, // G7: D
			{ notes: [43, 55, 59, 74], beats: 1, velocity: 76 }, // G7: D
			{ notes: [43, 55, 62, 71], beats: 3, velocity: 74 }, // G7: B
			{ notes: [48, 55, 60, 72], beats: 2, velocity: 76 }, // C: C
			{ notes: [48, 55, 60, 72], beats: 1, velocity: 74 }, // C: C
			{ notes: [48, 55, 60, 67], beats: 3, velocity: 68 } // C: G
		]
	},
	{
		id: "hallelujah",
		title: "Hallelujah Chorus (Opening)",
		composer: "Handel (Messiah)",
		bpm: 112,
		style: "Cinematic",
		ensemble: "Mixed",
		vowel: 55,
		phrase: "Hah-ee Loh-oo",
		steps: [
			{ notes: [50, 57, 62, 74], beats: 1.5, velocity: 98 }, // D
			{ notes: [45, 57, 61, 69], beats: 0.5, velocity: 92 }, // A
			{ notes: [47, 54, 59, 71], beats: 0.5, velocity: 92 }, // Bm
			{ notes: [45, 57, 61, 69], beats: 1.5, velocity: 96 }, // A
			{ notes: [50, 57, 62, 74], beats: 1.5, velocity: 100 }, // D
			{ notes: [45, 57, 61, 69], beats: 0.5, velocity: 94 }, // A
			{ notes: [47, 54, 59, 71], beats: 0.5, velocity: 94 }, // Bm
			{ notes: [45, 57, 61, 69], beats: 1.5, velocity: 98 }, // A
			{ notes: [43, 55, 59, 74], beats: 1, velocity: 98 }, // G
			{ notes: [45, 57, 61, 73], beats: 1, velocity: 100 }, // A
			{ notes: [50, 57, 62, 74], beats: 2, velocity: 104 } // D
		]
	},
	{
		id: "scarborough-fair",
		title: "Scarborough Fair",
		composer: "Traditional English (Dorian)",
		bpm: 86,
		style: "Ethereal",
		ensemble: "Women",
		vowel: 38,
		phrase: "Off",
		steps: [
			{ notes: [50, 57, 62], beats: 2 }, // Dm: D
			{ notes: [50, 57, 62], beats: 1 }, // Dm: D
			{ notes: [50, 57, 69], beats: 2 }, // Dm: A
			{ notes: [50, 57, 69], beats: 1 }, // Dm: A
			{ notes: [48, 55, 64], beats: 1 }, // C: E
			{ notes: [48, 55, 65], beats: 1 }, // C: F
			{ notes: [48, 55, 64], beats: 1 }, // C: E
			{ notes: [50, 57, 62], beats: 3 }, // Dm: D
			{ notes: [48, 55, 67], beats: 2 }, // C: G
			{ notes: [50, 57, 69], beats: 1 }, // Dm: A
			{ notes: [48, 55, 72], beats: 2 }, // C: C
			{ notes: [43, 59, 71], beats: 1 }, // G: B
			{ notes: [50, 57, 69], beats: 3 } // Dm: A
		]
	},
	{
		id: "dies-irae",
		title: "Dies Irae",
		composer: "Gregorian Chant",
		bpm: 78,
		style: "Gregorian",
		ensemble: "Men",
		vowel: 35,
		phrase: "Off",
		steps: [
			{ notes: [41, 53], beats: 1.5 }, // F
			{ notes: [40, 52], beats: 1 }, // E
			{ notes: [41, 53], beats: 1.5 }, // F
			{ notes: [38, 50], beats: 1.5 }, // D
			{ notes: [40, 52], beats: 1 }, // E
			{ notes: [36, 48], beats: 1.5 }, // C
			{ notes: [38, 50], beats: 2 }, // D
			{ notes: [38, 50], beats: 2 } // D
		]
	},
	{
		id: "barbershop-tag",
		title: "Barbershop Tag (Close Harmony)",
		composer: "Traditional Quartet",
		bpm: 84,
		style: "Barbershop",
		ensemble: "Men",
		vowel: 58,
		phrase: "Off",
		steps: [
			{ notes: [46, 53, 58, 62], beats: 2 }, // Bb
			{ notes: [43, 53, 59, 62], beats: 2 }, // G7
			{ notes: [48, 55, 58, 64], beats: 2 }, // C7
			{ notes: [41, 53, 57, 63], beats: 2 }, // F7
			{ notes: [46, 53, 58, 62], beats: 4 } // Bb
		]
	},
	{
		id: "f-major-cadence",
		title: "F Major Cadence (I–IV–V–I)",
		composer: "A/B Reference",
		bpm: 70,
		style: "Chamber",
		ensemble: "Mixed",
		vowel: 50,
		phrase: "Off",
		steps: [
			{ notes: [41, 53, 57, 65], beats: 2 }, // F
			{ notes: [46, 53, 58, 62], beats: 2 }, // Bb
			{ notes: [48, 55, 60, 64], beats: 2 }, // C
			{ notes: [41, 53, 57, 65], beats: 3 } // F
		]
	},
	{
		id: "a-minor-chorale",
		title: "A Minor Chorale",
		composer: "Bach-Style Reference",
		bpm: 80,
		style: "Chamber",
		ensemble: "Mixed",
		vowel: 50,
		phrase: "Off",
		steps: [
			{ notes: [45, 57, 64, 72], beats: 2 },
			{ notes: [41, 57, 65, 72], beats: 2 },
			{ notes: [43, 55, 62, 71], beats: 2 },
			{ notes: [48, 55, 64, 72], beats: 2 },
			{ notes: [45, 57, 64, 72], beats: 2 },
			{ notes: [50, 57, 65, 69], beats: 2 },
			{ notes: [40, 56, 64, 71], beats: 2 },
			{ notes: [45, 57, 64, 69], beats: 3 }
		]
	}
]
