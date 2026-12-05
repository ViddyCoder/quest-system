// Reads and writes the human-readable quest Markdown format:
//
//   Saved: <timestamp>
//
//   # <Quest name>          (one section per quest)
//   ## Map
//   Setting: <what the map depicts>   (optional)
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
  let mapSetting = "";
  for (const line of lines.slice(mapStart + 1)) {
    if (/^#{1,2}\s/.test(line.trim())) {
      break;
    }

    const settingLine = line.match(/^\s*Setting:\s*(.*?)\s*$/i);
    if (settingLine) {
      mapSetting = unescapeMarkdownCell(settingLine[1]);
      continue;
    }

    const match = line.match(/^\s*[-*]\s+(.+?)\s*$/);
    if (match) {
      settings.push(match[1].replace(/\\\|/g, "|").trim());
    }
  }

  if (!isValidMap(settings)) {
    throw new Error("The ## Map section must contain nine distinct settings.");
  }

  return { settings, mapSetting };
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

function parseQuestLines(lines) {
  const { settings, mapSetting } = parseMap(lines);
  return { mapSetting, settings, cards: parseRoute(lines, settings) };
}

/**
 * Parses quest Markdown into `[{ name, settings, cards }]`, one entry per quest.
 * Each quest is a `# Name` section holding `## Map` and `## Route`; a file with no
 * `#` heading is read as a single quest. Throws on invalid input.
 */
export function parseQuestsMarkdown(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  const sections = [];

  for (const line of lines) {
    const heading = line.match(/^#\s+(.+?)\s*$/);
    if (heading) {
      sections.push({ name: heading[1], lines: [] });
    } else if (sections.length > 0) {
      sections.at(-1).lines.push(line);
    }
  }

  if (sections.length === 0) {
    sections.push({ name: "Quest 1", lines });
  }

  return sections.map((section) => {
    try {
      return { name: section.name, ...parseQuestLines(section.lines) };
    } catch (error) {
      throw new Error(
        sections.length > 1 ? `${section.name}: ${error.message}` : error.message,
      );
    }
  });
}

function serializeQuest({ name, mapSetting, settings, cards }) {
  const rows = cards.map(
    (card, index) =>
      `| ${index + 1} | ${escapeMarkdownCell(card.item)} | ${escapeMarkdownCell(card.setting || "")} | ${escapeMarkdownCell(card.blocker || "")} | ${escapeMarkdownCell(card.notes || "")} |`,
  );

  return [
    `# ${name}`,
    "",
    "## Map",
    ...(mapSetting?.trim() ? [`Setting: ${escapeMarkdownCell(mapSetting.trim())}`, ""] : []),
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

/** The quests' content without the `Saved:` timestamp, for comparing two copies. */
export function serializeQuestsBody(quests) {
  return quests.map(serializeQuest).join("\n");
}

/** Serializes every quest (its map and route) into one Markdown file. */
export function serializeQuestsMarkdown(quests) {
  return [`Saved: ${new Date().toISOString()}`, "", serializeQuestsBody(quests)].join("\n");
}
