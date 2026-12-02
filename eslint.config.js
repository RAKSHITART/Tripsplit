import js from "@eslint/js";
import tseslint from "typescript-eslint";
export default tseslint.config(js.configs.recommended, ...tseslint.configs.recommended, { files: ["**/*.mjs"], languageOptions: { globals: { process: "readonly", console: "readonly", fetch: "readonly", Buffer: "readonly", URL: "readonly", setTimeout: "readonly" } } }, { ignores: ["node_modules/**",".next/**","next-env.d.ts"] });
