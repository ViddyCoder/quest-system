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

// Reads nine distinct location names from a reply listing one per line (numbered,
// bulleted or plain). Falls back to a single comma-separated line.
function getLayout(message) {
  const content = message?.content?.trim() || "";
  const clean = (value) =>
    value
      .replace(/^\s*(?:\d+\s*[.):-]|[-*•])\s*/, "")
      .replace(/\*\*|__|`/g, "")
      .replace(/^["'“]|["'”.]$/g, "")
      .trim();

  let names = content.split(/\r?\n/).map(clean).filter(Boolean);
  if (names.length < 9 && names.length > 0) {
    names = names.flatMap((line) => line.split(",")).map(clean).filter(Boolean);
  }

  const distinct = [];
  for (const name of names) {
    if (
      name.length <= 40 &&
      !distinct.some((existing) => existing.toLowerCase() === name.toLowerCase())
    ) {
      distinct.push(name);
    }
  }

  return distinct.length >= 9 ? distinct.slice(0, 9) : null;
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
    // GitHub Pages serves a project site from /<repo>/; the deploy workflow sets BASE_PATH.
    base: env.BASE_PATH || "/",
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

          server.middlewares.use(
            "/api/layout",
            apiMiddleware(async (request, response) => {
              const { mapSetting } = await readJson(request);
              if (typeof mapSetting !== "string" || !mapSetting.trim()) {
                sendJson(response, 400, { error: "A map setting is required" });
                return;
              }

              const message = await requestCompletion(
                bionicBaseUrl,
                bionicApiKey,
                [
                  {
                    role: "system",
                    content:
                      "You design maps for adventure quests. Given a map's setting, lay out a 3 x 3 grid " +
                      "of nine distinct locations found in that setting. Neighbouring cells should make " +
                      "sense next to each other. Give each location a short name of one to three words. " +
                      "Reply with exactly nine lines, one location name per line, in reading order " +
                      "(top-left to bottom-right), with no numbering and no explanation.",
                  },
                  {
                    role: "user",
                    content: `Map setting: ${mapSetting.trim()}`,
                  },
                ],
                3000,
              );
              const settings = getLayout(message);

              if (!settings) {
                sendJson(response, 502, {
                  error:
                    "The model did not return nine distinct locations. Try suggesting a layout again.",
                });
                return;
              }

              sendJson(response, 200, { settings });
            }),
          );
        },
      },
    ],
  };
});
