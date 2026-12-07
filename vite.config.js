import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { TASK_NAMES, TaskError, runTask } from "./src/llm/tasks.js";

// The app version comes from package.json; bump it there (npm version <x.y.z>).
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

async function readJson(request) {
  let body = "";

  for await (const chunk of request) {
    body += chunk;
  }

  return JSON.parse(body || "{}");
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

// Adapter for the local OpenAI-compatible model.
function localCompletion(baseUrl, apiKey) {
  return async ({ system, user, maxTokens }) => {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemma-4-12b-qat",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.7,
        max_tokens: maxTokens,
      }),
    });
    const responseText = await response.text();

    if (!response.ok) {
      throw new Error(`Bionic request failed: ${responseText}`);
    }

    const message = JSON.parse(responseText).choices?.[0]?.message;
    return { content: message?.content, reasoning: message?.reasoning_content };
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const complete = localCompletion(
    env.BIONIC_BASE_URL || "http://localhost:1235/v1",
    env.BIONIC_API_KEY || "dummy",
  );

  return {
    // GitHub Pages serves a project site from /<repo>/; the deploy workflow sets BASE_PATH.
    base: env.BASE_PATH || "/",
    define: {
      __APP_VERSION__: JSON.stringify(version),
    },
    plugins: [
      react(),
      // Installable app with offline support. The service worker precaches the built app; a new
      // deploy is downloaded in the background and applied when the user accepts the update
      // prompt (see src/AppFooter.jsx). It only runs in builds, not under `npm run dev`.
      VitePWA({
        registerType: "prompt",
        injectRegister: false,
        // The icons are already precached by globPatterns below.
        includeManifestIcons: false,
        manifest: {
          name: "Quest Maker",
          short_name: "Quest Maker",
          description: "Plan quests: a map of settings and a route of items and blockers.",
          display: "standalone",
          theme_color: "#526844",
          background_color: "#f0f1eb",
          // Relative to the manifest, so they work under the GitHub Pages base path.
          icons: [
            { src: "icons/quest-icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/quest-icon-256.png", sizes: "256x256", type: "image/png" },
            { src: "icons/quest-icon-512.png", sizes: "512x512", type: "image/png" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,png,svg,ico}"],
          // Never answer the dev server's LLM routes with the cached app page.
          navigateFallbackDenylist: [/\/api\//],
        },
      }),
      {
        name: "bionic-quest-api",
        configureServer(server) {
          // POST /api/placement, /api/blocker and /api/layout; see src/llm/tasks.js.
          for (const name of TASK_NAMES) {
            server.middlewares.use(`/api/${name}`, async (request, response) => {
              if (request.method !== "POST") {
                sendJson(response, 405, { error: "Method not allowed" });
                return;
              }

              try {
                sendJson(response, 200, await runTask(name, await readJson(request), complete));
              } catch (error) {
                sendJson(response, error instanceof TaskError ? error.status : 500, {
                  error: error.message,
                });
              }
            });
          }
        },
      },
    ],
  };
});
