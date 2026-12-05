// Reads and writes the human-readable quest Markdown format:
//
//   # Saved Quest
//   Saved: <timestamp>
//   ## Map
//   - <nine settings>
//   ## Route
//   | Stop | Item | Setting | Blocker | Notes |

function escapeMarkdownCell(value) {
  return String(value)
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "\\|");
}

function unescapeMarkdownCell(value) {
  return value.replace(/<br>/gi, "\n");
}

function parseMarkdownRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) {
    return [];
  }

  const cells = [];
  let cell = "";

  for (let index = 1; index < trimmed.length - 1; index += 1) {
    if (trimmed[index] === "\\" && trimmed[index + 1] === "|") {
      cell += "|";
      index += 1;
    } else if (trimmed[index] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += trimmed[index];
    }
  }

  cells.push(cell.trim());
  return cells;
}

export function isValidMap(settings) {
  return (
    Array.isArray(settings) &&
    settings.length === 9 &&
    settings.every((setting) => typeof setting === "string" && setting.trim()) &&
    new Set(settings).size === 9
  );
}

function parseMap(lines) {
  const mapStart = lines.findIndex((line) => line.trim().toLowerCase() === "## map");

  if (mapStart < 0) {
    throw new Error("The quest file does not contain a ## Map section.");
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

  if (!isValidMap(settings)) {
    throw new Error("The ## Map section must contain nine distinct settings.");
  }

  return settings;
}

function parseRoute(lines, settings) {
  const stops = lines
    .map(parseMarkdownRow)
    .filter((cells) => cells.length >= 2 && /^\d+$/.test(cells[0]) && cells[1].length > 0)
    .map((cells) => ({
      order: Number(cells[0]),
      item: unescapeMarkdownCell(cells[1]),
      setting: unescapeMarkdownCell(cells[2] || ""),
      blocker: unescapeMarkdownCell(cells[3] || ""),
      notes: unescapeMarkdownCell(cells[4] || ""),
    }))
    .sort((first, second) => first.order - second.order);

  const unknown = stops.find((stop) => stop.setting && !settings.includes(stop.setting));
  if (unknown) {
    throw new Error(
      `Stop ${unknown.order} uses the setting "${unknown.setting}", which is not on the map.`,
    );
  }

  return stops.map(({ item, setting, blocker, notes }) => ({
    item,
    setting,
    blocker,
    notes,
  }));
}

/** Parses quest Markdown into `{ settings, cards }`. Throws on invalid input. */
export function parseQuestMarkdown(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  const settings = parseMap(lines);
  return { settings, cards: parseRoute(lines, settings) };
}

/** Serializes the map and route into quest Markdown. */
export function serializeQuestMarkdown(settings, cards) {
  const rows = cards.map(
    (card, index) =>
      `| ${index + 1} | ${escapeMarkdownCell(card.item)} | ${escapeMarkdownCell(card.setting || "")} | ${escapeMarkdownCell(card.blocker || "")} | ${escapeMarkdownCell(card.notes || "")} |`,
  );

  return [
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
    ...rows,
    "",
  ].join("\n");
}
