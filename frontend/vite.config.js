import { defineConfig } from "vite";

const classicScript = {
  name: "tacsim-classic-script",
  enforce: "post",
  transformIndexHtml: html => html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/,
    '<script>var __tacsimScriptURL=new URL("$1",location.href).href</script><script defer src="$1"></script>'),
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
    rolldownOptions: {
      output: { format: "iife" },
      // Classic scripts have no import.meta.url: use the bundle's own address so the loaders' default
      // decoder URLs (Draco, Basis) still resolve next to it.
      transform: { define: { "import.meta.url": "__tacsimScriptURL" } },
    },
  },
  server: {
    port: 5173,
    // During `npm run dev` the API calls go to the FastAPI server.
    proxy: { "/api": "http://localhost:8000" },
  },
});
