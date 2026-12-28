import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Addresses are relative, so the built editor works in any folder of any site.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { target: "es2023", assetsInlineLimit: 0 },
});
