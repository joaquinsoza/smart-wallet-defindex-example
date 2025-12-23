import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: {
    global: "globalThis",
  },
  resolve: {
    alias: {
      buffer: "buffer",
    },
    preserveSymlinks: false,
    dedupe: ["@stellar/stellar-sdk", "@stellar/stellar-base"],
  },
  optimizeDeps: {
    include: [
      "buffer",
      "@stellar/stellar-sdk",
      "@stellar/stellar-sdk/rpc",
      "@stellar/stellar-base",
    ],
    esbuildOptions: {
      define: {
        global: "globalThis",
      },
    },
  },
  build: {
    commonjsOptions: {
      include: [/node_modules/, /smart-account-kit/],
      transformMixedEsModules: true,
    },
  },
});
