import type { choirProcessorConfig } from "./models.ts"

export default function registerChoirProcessor(
	config: ReturnType<typeof choirProcessorConfig>
): void