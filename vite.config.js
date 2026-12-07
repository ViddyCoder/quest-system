import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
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
