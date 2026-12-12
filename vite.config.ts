import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Relative base: the site works under https://<user>.github.io/Flight_Price_Predictor/ and at a domain root.
export default defineConfig({
  base: "./",
  plugins: [react()],
  test: { environment: "jsdom", setupFiles: "src/test/setup.ts" },
});
