// Nitro's preset decides the shape of the build. Cloudflare Workers is where the
// app is hosted; set NITRO_PRESET=node-server for a standalone Node server
// (`npm start`), or Vercel's own environment picks "vercel".
process.env.NITRO_PRESET =
  process.env.NITRO_PRESET || (process.env.VERCEL ? "vercel" : "cloudflare_module");

// The version shown at the foot of Settings. Notion is the source of truth —
// the newest "Phase" on the Tesoro Project Kanban (v0.7 Active Dev -> 0.7.0) —
// read at build time when NOTION_TOKEN is set on the deployment. Without it
// (local dev, a fork) package.json's version is used, which is kept in step by
// hand. "(alpha)" until the app says otherwise, then the commit on Vercel so
// "which build am I looking at" has an answer. Set as a VITE_ variable because
// the config below injects those into the app.
{
  const { version: pkgVersion } = JSON.parse(
    readFileSync(new URL("./package.json", import.meta.url), "utf8"),
  ) as { version?: string };
  const phase = await latestPhase().catch((err: unknown) => {
    console.warn(`[version] Could not read the version from Notion: ${String(err)}`);
    return null;
  });
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7);
  // Whichever is further on: a version bumped in package.json is not held back
  // by a Kanban that has not caught up yet.
  const parts = (v?: string | null) => (v || "0.0.0").split(".").map((n) => Number(n) || 0);
  const newer = (a?: string | null, b?: string | null) => {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < 3; i++)
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? a : b;
    return a || b;
  };
  process.env.VITE_APP_VERSION = [
    `${newer(phase?.version, pkgVersion) || "0.0.0"} (alpha)`,
    sha && `· ${sha}`,
  ]
    .filter(Boolean)
    .join(" ");
}

// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import path from "node:path";
import { readFileSync } from "node:fs";
// @ts-expect-error — plain .mjs shared with the release workflow; no type declarations.
import { latestPhase } from "./scripts/notion-version.mjs";
import type { Plugin } from "vite";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";

// @lovable.dev/mcp-js asserts its resolved routesDir sits under the project root with a
// plain `startsWith`, but compares Vite's `config.root` (always POSIX slashes, even on
// Windows) against `path.resolve()` output (backslashes on Windows) — so the check throws
// on every Windows path. Hand its configResolved hook a platform-native root instead.
// No-op on Linux/macOS, where path.resolve returns the identical string.
function withNativeRoot(plugin: Plugin): Plugin {
  const hook = plugin.configResolved;
  if (typeof hook !== "function") return plugin;
  return {
    ...plugin,
    configResolved(config) {
      const nativeRoot = new Proxy(config, {
        get: (target, prop, receiver) =>
          prop === "root" ? path.resolve(target.root) : Reflect.get(target, prop, receiver),
      });
      return hook.call(this, nativeRoot);
    },
  };
}

const jsxDevShim = path.resolve("./src/lib/jsx-dev-runtime-shim.js");

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // Cast: the wrapper's nitro type is narrower than Nitro's own options.
  nitro: {
    alias: {
      "react/jsx-dev-runtime": jsxDevShim,
    },
    cloudflare: { deployConfig: true, nodeCompat: true },
    experimental: { tasks: true },
    tasks: { "cars:promote": { handler: path.resolve("./src/tasks/promote-staged-cars.ts") } },
    // Replaces the pg_cron job tesoro-promote-staged-cars.
    scheduledTasks: { "*/10 * * * *": ["cars:promote"] },
  } as never,
  vite: {
    server: {
      host: "0.0.0.0",
      port: 3000,
    },
    plugins: [
      withNativeRoot(mcpPlugin()),
      // clerk-js touches browser globals when imported, which crashes the Worker: give every
      // build except the browser's an empty stand-in. (A Nitro alias would hit the browser too.)
      {
        name: "clerk-js-server-stub",
        enforce: "pre",
        resolveId(id) {
          if (id === "@clerk/clerk-js" && this.environment?.name !== "client")
            return path.resolve("./src/lib/clerk-js-server-stub.ts");
        },
      } as Plugin,
    ],
  },
});
