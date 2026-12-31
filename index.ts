export { CHOIR_NOSE, CHOIR_VOICES, CHOIR_VOWELS, type ChoirVoice } from "./src/voices.ts"
export {
	CHOIR_CONTROLS,
	CHOIR_ENGINES,
	CHOIR_PHRASES,
	parseSyllables,
	type ChoirMode,
	CHOIR_DEFAULTS,
	CHOIR_ENSEMBLES,
	CHOIR_KNOBS,
	CHOIR_ONSETS,
	CHOIR_STYLES,
	choirProcessorConfig,
	loadChoirAir,
	matchChoirStyle,
	matchChoirVowel,
	sanitiseChoirSettings,
	toProcessorSettings,
	type ChoirEnsemble,
	type ChoirKnob,
	type ChoirOnset,
	type ChoirProcessorSettings,
	type ChoirSettings,
	type ChoirStyle
} from "./src/models.ts"
export {
	CHOIR_PROCESSOR_NAME,
	ChoirEngine,
	EVENT_CHOIR_CONFIG,
	loadChoirWorklet
} from "./src/choir-engine.ts"
export { default as registerChoirProcessor } from "./src/processor.js"