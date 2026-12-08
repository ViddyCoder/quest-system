// Reads and writes the human-readable quest Markdown format:
//
//   Saved: <timestamp>
//
//   # <Quest name>          (one section per quest)
//   Description: <a quick description of the quest>   (optional)
//   ## Map
//   Setting: <what the map depicts>   (optional)
//   - <nine settings>
//   ## Route
//   | Stop | Item | Setting | Blocker | Notes | Foreign | Id |
//
// Stops are ordered by their row in the table. The Stop number is a label for readers: it is
// written on save but ignored on load, so reordering by hand means moving rows. In the Calendar
// quest the Stop number is the stop's 3-digit day code instead (see calendar.js).
// Id: a globally unique id given to a stop's item once another stop (in any quest) links to it;
// empty otherwise. Foreign: the ids of items from other stops that this stop combines with its
// own item, in order, with "*" marking where its own item goes (e.g. "*, i-3k9x0q2m7a").
// Files without the Foreign and Id columns still load: columns are found by their header.

import { isCalendarQuest, stopLabel } from "./calendar";

/** Marks the stop's own item in a card's ordered `parts` list; other entries are item ids. */
export const OWN_ITEM = "*";

function escapeMarkdownCell(value) {
  return String(value)
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "\\|");
}

function unescapeMarkdownCell(value) {
  return value.replace(/<br>/gi, "\n");
}

// For "Key: value" lines, which (unlike table cells) are not split on pipes first.
function unescapeMarkdownLine(value) {
  return unescapeMarkdownCell(value.replace(/\\\|/g, "|"));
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
      mapSetting = unescapeMarkdownLine(settingLine[1]);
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

const ROUTE_COLUMNS = ["stop", "item", "setting", "blocker", "notes", "foreign", "id"];

// Column positions, from the table's header row; files without one use the original order.
function routeColumns(rows) {
  const header = rows.find((cells) => cells[0]?.toLowerCase() === "stop");
  const columns = {};
  ROUTE_COLUMNS.forEach((name, index) => {
    const position = header
      ? header.findIndex((cell) => cell.toLowerCase() === name)
      : index;
    columns[name] = position;
  });
  return columns;
}

/** Reads a Foreign cell into an ordered parts list that always holds OWN_ITEM once. */
export function parseParts(value) {
  const parts = [];
  for (const part of String(value || "").split(",")) {
    const trimmed = part.trim();
    if (trimmed && !parts.includes(trimmed)) {
      parts.push(trimmed);
    }
  }
  if (!parts.includes(OWN_ITEM)) {
    parts.unshift(OWN_ITEM);
  }
  return parts;
}

const isHeaderRow = (cells) => cells[0]?.toLowerCase() === "stop";
const isDividerRow = (cells) => cells.every((cell) => /^:?-+:?$/.test(cell));

function parseRoute(lines, settings) {
  const rows = lines.map(parseMarkdownRow).filter((cells) => cells.length >= 2);
  const columns = routeColumns(rows);
  const cell = (cells, name) => (columns[name] >= 0 ? cells[columns[name]] || "" : "");

  // Stops are in row order; the Stop column is only a label, rewritten on every save. Every row
  // after the header is a stop, even with an empty item or Stop cell, so reloading never drops a
  // stop (or its blocker) whose item was being retyped. Only the divider and blank rows are skipped.
  const headerIndex = rows.findIndex(isHeaderRow);
  const stops = rows
    .slice(headerIndex + 1)
    .filter((cells) => !isDividerRow(cells) && cells.some((value) => value))
    .map((cells) => ({
      item: unescapeMarkdownCell(cell(cells, "item")),
      setting: unescapeMarkdownCell(cell(cells, "setting")),
      blocker: unescapeMarkdownCell(cell(cells, "blocker")),
      notes: unescapeMarkdownCell(cell(cells, "notes")),
      parts: parseParts(cell(cells, "foreign")),
      itemId: cell(cells, "id").trim(),
    }));

  const unknownIndex = stops.findIndex(
    (stop) => stop.setting && !settings.includes(stop.setting),
  );
  if (unknownIndex >= 0) {
    throw new Error(
      `Stop ${unknownIndex + 1} uses the setting "${stops[unknownIndex].setting}", which is not on the map.`,
    );
  }

  return stops;
}

// The optional "Description:" line between the quest's heading and its first "##" section.
function parseDescription(lines) {
  for (const line of lines) {
    if (/^#{1,2}\s/.test(line.trim())) {
      break;
    }
    const match = line.match(/^\s*Description:\s*(.*?)\s*$/i);
    if (match) {
      return unescapeMarkdownLine(match[1]);
    }
  }
  return "";
}

function parseQuestLines(lines) {
  const { settings, mapSetting } = parseMap(lines);
  return {
    description: parseDescription(lines),
    mapSetting,
    settings,
    cards: parseRoute(lines, settings),
  };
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

// The Foreign cell: empty unless the stop links items from other stops.
function serializeParts(parts) {
  return parts && parts.some((part) => part !== OWN_ITEM) ? parts.join(", ") : "";
}

function serializeQuest({ name, description, mapSetting, settings, cards }) {
  const isCalendar = isCalendarQuest(name);
  const rows = cards.map((card, index) => {
    const cells = [
      stopLabel(isCalendar, index),
      card.item,
      card.setting || "",
      card.blocker || "",
      card.notes || "",
      serializeParts(card.parts),
      card.itemId || "",
    ].map(escapeMarkdownCell);
    return `| ${cells.join(" | ")} |`;
  });

  return [
    `# ${name}`,
    "",
    ...(description?.trim()
      ? [`Description: ${escapeMarkdownCell(description.trim())}`, ""]
      : []),
    "## Map",
    ...(mapSetting?.trim() ? [`Setting: ${escapeMarkdownCell(mapSetting.trim())}`, ""] : []),
    ...settings.map((setting) => `- ${escapeMarkdownCell(setting)}`),
    "",
    "## Route",
    "",
    "| Stop | Item | Setting | Blocker | Notes | Foreign | Id |",
    "| ---: | --- | --- | --- | --- | --- | --- |",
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
