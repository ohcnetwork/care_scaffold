import federation from "@originjs/vite-plugin-federation";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    federation({
      name: "__PLUGIN_FED_NAME__",
      filename: "remoteEntry.js",
      // `./manifest` is the ONLY thing the host can import. It is also the only
      // guaranteed load-time hook for side-effectful registrations.
      exposes: { "./manifest": "./src/manifest.tsx" },
      // Hooks and links must read the same React contexts as the host.
      shared: ["react", "react-dom", "react-i18next", "@tanstack/react-query", "@tanstack/react-router"],
    }),
    tailwindcss(),
    react(),
  ],
  build: {
    target: "esnext",
    minify: true,
    // Federation links the resulting stylesheet when the host requests the manifest.
    cssCodeSplit: false,
    // Absolute preload URLs would fetch remote chunks from the host origin.
    modulePreload: false,
    rollupOptions: {
      external: [],
      input: { main: "./index.html" },
      output: { format: "esm" },
    },
  },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  preview: {
    port: __PLUGIN_PORT__,
    host: "127.0.0.1",
    strictPort: true,
    cors: true,
  },
});
