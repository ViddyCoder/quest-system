import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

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

async function requestCompletion(baseUrl, apiKey, messages, maxTokens) {
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemma-4-12b-qat",
        messages,
        temperature: 0.7,
        max_tokens: maxTokens,
      }),
    },
  );
  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(`Bionic request failed: ${responseText}`);
  }

  return JSON.parse(responseText).choices?.[0]?.message;
}

function getSetting(message, settings) {
  const content = message?.content?.trim();
  if (content) {
    const match = settings.find(
      (setting) => setting.toLowerCase() === content.replace(/[.,"'`]/g, "").trim().toLowerCase(),
    );
    if (match) {
      return match;
    }

    const contentMatches = settings.filter((setting) =>
      new RegExp(`\\b${setting.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(
        content,
      ),
    );
    if (contentMatches.length === 1) {
      return contentMatches[0];
    }
  }

  const reasoning = message?.reasoning_content || "";
  const explicitSelections = [
    ...reasoning.matchAll(
      /(?:FINAL SETTING|final (?:answer|choice|selection)|selected setting)\s*[:=-]\s*["'“]?([^\n"'”]+)/gi,
    ),
  ];

  for (const selection of explicitSelections.reverse()) {
    const value = selection[1].replace(/[.,"'`”]/g, "").trim().toLowerCase();
    const match = settings.find((setting) => setting.toLowerCase() === value);
    if (match) {
      return match;
    }
  }

  return null;
}

function getBlocker(message) {
  const content = message?.content?.trim();
  if (content) {
    const blocker = content
      .replace(/^FINAL BLOCKER\s*:\s*/i, "")
      .replace(/^["'“]|["'”]$/g, "")
      .trim();
    return /^(?:<[^>]+>|\[[^\]]+\]|(?:the )?blocker(?: text)?)[.!?]?$/i.test(
      blocker,
    )
      ? null
      : blocker;
  }

  const reasoning = message?.reasoning_content || "";
  const finalBlockers = [
    ...reasoning.matchAll(
      /(?:FINAL BLOCKER|final (?:answer|blocker))\s*[:=-]\s*["'“]?(.+?)["'”]?\s*(?:\r?\n|$)/gi,
    ),
  ];

  return finalBlockers.at(-1)?.[1]?.trim() || null;
}

function apiMiddleware(handler, method = "POST") {
  return async (request, response) => {
    if (request.method !== method) {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    try {
      await handler(request, response);
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const bionicBaseUrl = env.BIONIC_BASE_URL || "http://localhost:1235/v1";
  const bionicApiKey = env.BIONIC_API_KEY || "dummy";

  return {
    plugins: [
      react(),
      {
        name: "bionic-quest-api",
        configureServer(server) {
          server.middlewares.use(
            "/api/placement",
            apiMiddleware(async (request, response) => {
              const { item, settings } = await readJson(request);
              if (!item || !Array.isArray(settings) || settings.length === 0) {
                sendJson(response, 400, {
                  error: "An item and a non-empty settings list are required",
                });
                return;
              }

              const message = await requestCompletion(
                bionicBaseUrl,
                bionicApiKey,
                [
                  {
                    role: "system",
                    content:
                      "Choose the single setting that best fits the item from the provided list. " +
                      "Reply with only the exact setting name, with no explanation.",
                  },
                  {
                    role: "user",
                    content:
                      `For this item presented, which setting am I most likely to find it among this list of settings?\n` +
                      `Item: ${item}\nSettings: ${settings.join(", ")}`,
                  },
                ],
                3000,
              );
              const setting = getSetting(message, settings);

              if (!setting) {
                sendJson(response, 502, {
                  error:
                    "The model did not return a setting from the map. Try generating placement again.",
                });
                return;
              }

              sendJson(response, 200, { setting });
            }),
          );

          server.middlewares.use(
            "/api/blocker",
            apiMiddleware(async (request, response) => {
              const { item, nextItem, setting } = await readJson(request);
              if (!item || !nextItem || !setting) {
                sendJson(response, 400, {
                  error: "Current item, next item, and setting are required",
                });
                return;
              }

              const message = await requestCompletion(
                bionicBaseUrl,
                bionicApiKey,
                [
                  {
                    role: "system",
                    content:
                      "For the given current item and next item and setting, construct a situation in one or two sentences where the next item is needed to get the current item in that setting."
                  },
                  {
                    role: "user",
                    content:
                      `Current item: ${item}\nNext item: ${nextItem}\nSetting: ${setting}`,
                  },
                ],
                3000,
              );
              const blocker = getBlocker(message);

              if (!blocker) {
                sendJson(response, 502, {
                  error:
                    "The model did not return a blocker. Try generating it again.",
                });
                return;
              }

              sendJson(response, 200, { blocker });
            }),
          );
        },
      },
    ],
  };
});
