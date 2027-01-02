import { resolve } from "node:path"
import { defineConfig } from "vite"

export default defineConfig({
	root: "demo",
	base: "./",
	server: { fs: { allow: [".."] } },
	build: {
		outDir: "../site",
		emptyOutDir: true,
		target: "es2022",
		rollupOptions: {
			input: {
				main: resolve(import.meta.dirname, "demo/index.html"),
				test: resolve(import.meta.dirname, "demo/test.html"),
				tech: resolve(import.meta.dirname, "demo/tech.html")
			}
		}
	}
})
