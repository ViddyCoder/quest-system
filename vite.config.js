import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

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
      if (error.code === "ENOENT") {
        sendJson(response, 404, {
          error: "No saved quest found. Save a quest first.",
        });
        return;
      }

      sendJson(response, 500, { error: error.message });
    }
  };
}

function parseMarkdownRow(line) {
  if (!line.startsWith("|") || !line.endsWith("|")) {
    return [];
  }

  const cells = [];
  let cell = "";

  for (let index = 1; index < line.length - 1; index += 1) {
    if (line[index] === "\\" && line[index + 1] === "|") {
      cell += "|";
      index += 1;
    } else if (line[index] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += line[index];
    }
  }

  cells.push(cell.trim());
  return cells;
}

function parseSavedQuest(markdown) {
  const cards = markdown
    .split(/\r?\n/)
    .map(parseMarkdownRow)
    .filter(
      (cells) =>
        cells.length >= 3 &&
        /^\d+$/.test(cells[0]) &&
        cells[1].length > 0 &&
        cells[2].length > 0,
    )
    .map((cells) => ({
      order: Number(cells[0]),
      item: cells[1].replace(/<br>/gi, "\n"),
      setting: cells[2].replace(/<br>/gi, "\n"),
      blocker: (cells[3] || "").replace(/<br>/gi, "\n"),
      notes: (cells[4] || "").replace(/<br>/gi, "\n"),
    }))
    .sort((first, second) => first.order - second.order)
    .map(({ item, setting, blocker, notes }) => ({
      item,
      setting,
      blocker,
      notes,
    }));

  if (cards.length === 0) {
    throw new Error("The saved Markdown file contains no valid quest stops.");
  }

  return cards;
}

function parseMap(markdown) {
  const lines = markdown.split(/\r?\n/);
  const mapStart = lines.findIndex((line) => line.trim().toLowerCase() === "## map");

  if (mapStart < 0) {
    throw new Error("The saved quest does not contain a ## Map section.");
  }

  const settings = [];
  for (const line of lines.slice(mapStart + 1)) {
    if (/^#{1,2}\s/.test(line.trim())) {
      break;
    }

    const match = line.match(/^\s*[-*]\s+(.+?)\s*$/);
    if (match) {
      settings.push(match[1].replace(/\\\|/g, "|").trim());
    }
  }

  if (
    settings.length !== 9 ||
    settings.some((setting) => !setting) ||
    new Set(settings).size !== 9
  ) {
    throw new Error("The ## Map section must contain nine distinct settings.");
  }

  return settings;
}

function escapeMarkdownCell(value) {
  return String(value)
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "\\|");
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
            "/api/map",
            apiMiddleware(async (request, response) => {
              const markdown = await readFile(
                resolve(process.cwd(), "saved-quest.md"),
                "utf8",
              );
              sendJson(response, 200, { settings: parseMap(markdown) });
            }, "GET"),
          );
          server.middlewares.use(
            "/api/load",
            apiMiddleware(async (request, response) => {
              const markdown = await readFile(
                resolve(process.cwd(), "saved-quest.md"),
                "utf8",
              );
              sendJson(response, 200, { cards: parseSavedQuest(markdown) });
            }, "GET"),
          );
          server.middlewares.use(
            "/api/save",
            apiMiddleware(async (request, response) => {
              const { cards, settings } = await readJson(request);
              if (
                !Array.isArray(settings) ||
                settings.length !== 9 ||
                settings.some(
                  (setting) =>
                    typeof setting !== "string" || !setting.trim(),
                ) ||
                new Set(settings).size !== 9
              ) {
                sendJson(response, 400, {
                  error: "The map must contain nine distinct settings",
                });
                return;
              }

              if (
                !Array.isArray(cards) ||
                cards.length === 0 ||
                cards.some(
                  (card) =>
                    typeof card.item !== "string" ||
                    !card.item.trim() ||
                    typeof card.setting !== "string" ||
                    !card.setting.trim() ||
                    (card.blocker !== undefined &&
                      typeof card.blocker !== "string") ||
                    (card.notes !== undefined && typeof card.notes !== "string"),
                )
              ) {
                sendJson(response, 400, {
                  error: "At least one card with an item and setting is required",
                });
                return;
              }

              const rows = cards
                .map(
                  (card, index) =>
                    `| ${index + 1} | ${escapeMarkdownCell(card.item)} | ${escapeMarkdownCell(card.setting)} | ${escapeMarkdownCell(card.blocker || "")} | ${escapeMarkdownCell(card.notes || "")} |`,
                )
                .join("\n");
              const markdown = [
                "# Saved Quest",
                "",
                `Saved: ${new Date().toISOString()}`,
                "",
                "## Map",
                ...settings.map((setting) => `- ${escapeMarkdownCell(setting)}`),
                "",
                "## Route",
                "",
                "| Stop | Item | Setting | Blocker | Notes |",
                "| ---: | --- | --- | --- | --- |",
                rows,
                "",
              ].join("\n");
              const filePath = resolve(process.cwd(), "saved-quest.md");

              await writeFile(filePath, markdown, "utf8");
              sendJson(response, 200, { filename: "saved-quest.md" });
            }),
          );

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
