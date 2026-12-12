import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Relative base: the site works under https://<user>.github.io/Flight_Price_Predictor/ and at a domain root.
export default defineConfig({
  base: "./",
  plugins: [react()],
  // Without this, the address 127.0.0.1 fails on computers where "localhost" means IPv6.
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
  test: { environment: "jsdom", setupFiles: "src/test/setup.ts" },
});
