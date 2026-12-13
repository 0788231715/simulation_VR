import { defineConfig } from "vite";

// The build is one classic (non-module) script with relative paths, so dist/index.html also works
// when opened straight from disk (file://), as the original trainer did.
const classicScript = {
  name: "tacsim-classic-script",
  enforce: "post",
  transformIndexHtml: html => html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, '<script defer src="$1"></script>'),
};

export default defineConfig({
  base: "./",
  plugins: [classicScript],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2020",
    modulePreload: false,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: { output: { format: "iife" } },
  },
  server: {
    port: 5173,
    // During `npm run dev` the API calls go to the FastAPI server.
    proxy: { "/api": "http://localhost:8000" },
  },
});
