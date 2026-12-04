import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` revienta fuera de Next a propósito; en los tests no
      // hay navegador del que cuidarse.
      "server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Los tests de fecha comparan contra la hora de Chile, así que la del
    // equipo que los corre no puede influir.
    env: { TZ: "UTC" },
  },
});
