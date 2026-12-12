import { defineConfig, configDefaults } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({ test: { exclude: [...configDefaults.exclude, "tests/playwright/**"] }, resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } } });
