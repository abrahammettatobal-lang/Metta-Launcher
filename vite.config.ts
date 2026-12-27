import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { version } = JSON.parse(
  readFileSync(path.resolve(__dirname, "package.json"), "utf8"),
) as { version: string };

const host = process.env.TAURI_DEV_HOST;

/** El protocolo de recursos de Tauri no manda cabeceras CORS y WebKit descarta los recursos con crossorigin. */
function stripCrossoriginForTauri(): Plugin {
  return {
    name: "strip-crossorigin-for-tauri",
    apply: "build",
    transformIndexHtml(html) {
      return html
        .replace(/\s+crossorigin(?:="[^"]*")?/g, "")
        .replace(/<link rel="modulepreload"[^>]*>\s*/g, "");
    },
  };
}

/** En desarrollo, Vite empaquetaría aparte el traductor y habría dos copias: una sin idioma. */
function singleTranslator(): Plugin {
  return {
    name: "single-translator",
    enforce: "post",
    configResolved(config) {
      for (const options of [config.optimizeDeps, config.environments.client.optimizeDeps])
        if (options.include) options.include = [...options.include.filter((id) => !id.startsWith("@/i18n")), "react/jsx-runtime", "react/jsx-dev-runtime"];
    },
  };
}

export default defineConfig(() => ({
  // Hace falta en las compilaciones de Tauri (protocolo tauri:// y de recursos).
  base: "./",
  // Todo el JSX pasa por src/i18n, que lo traduce al pintarlo.
  plugins: [react({ jsxImportSource: "@/i18n" }), stripCrossoriginForTauri(), singleTranslator()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target:
      process.env.TAURI_ENV_PLATFORM === "windows"
        ? "chrome105"
        : ["es2020", "safari14"],
    minify: process.env.TAURI_ENV_DEBUG ? false : ("esbuild" as const),
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    modulePreload: {
      polyfill: false,
    },
    cssTarget: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari14",
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
