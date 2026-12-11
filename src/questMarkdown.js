// Reads and writes the human-readable quest Markdown format:
//
//   Saved: <timestamp>
//
//   # <Quest name>          (one section per quest)
//   Description: <a quick description of the quest>   (optional)
//   Type: <Calendar or Events>   (optional; without it the quest is a Blockers quest)
//   ## Map
//   Setting: <what the map depicts>   (optional)
//   - <nine settings>
//   ## Route
//   | Stop | Item | Setting | Blocker | Notes | Foreign | Id |
//
// Stops are ordered by their row in the table. The Stop number is a label for readers: it is
// written on save but ignored on load, so reordering by hand means moving rows. In the Calendar
// quest the Stop number is the stop's 4-digit day code (MMDD) instead, and in an Events quest it is the
// stop's date, yyyy/mm/dd, which does set the order: Events stops load sorted by date (see
// calendar.js).
// Id: a globally unique id given to a stop's item once another stop (in any quest) links to it;
// empty otherwise. Foreign: the ids of items from other stops that this stop combines with its
// own item, in order, with "*" marking where its own item goes (e.g. "*, i-3k9x0q2m7a").
// Files without the Foreign and Id columns still load: columns are found by their header.
//
//   # Settings              (not a quest; "Settings" can't be a quest's name)
//   ## Prompts
//   ### Blocker
//   <the system prompt used to generate blockers>
//
// Without a Settings section (or with an empty prompt) the default prompt is used.

import {
  CALENDAR_QUEST_NAME,
  DEFAULT_QUEST_TYPE,
  parseEventDate,
  questTypeFromLabel,
  questTypeLabel,
  sortByDate,
  stopLabel,
} from "./calendar";
import { DEFAULT_BLOCKER_PROMPT } from "./llm/tasks";

/** The heading of the file's settings section, which is never read as a quest. */
export const SETTINGS_HEADING = "Settings";

export const DEFAULT_APP_SETTINGS = { blockerPrompt: DEFAULT_BLOCKER_PROMPT };

/** Whether a quest name is reserved for the settings section. */
export function isReservedQuestName(name) {
  return String(name).trim().toLowerCase() === SETTINGS_HEADING.toLowerCase();
}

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

function parseRoute(lines, settings, type) {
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
      date: type === "events" ? parseEventDate(cell(cells, "stop")) : "",
    }));

  const unknownIndex = stops.findIndex(
    (stop) => stop.setting && !settings.includes(stop.setting),
  );
  if (unknownIndex >= 0) {
    throw new Error(
      `Stop ${unknownIndex + 1} uses the setting "${stops[unknownIndex].setting}", which is not on the map.`,
    );
  }

  return type === "events" ? sortByDate(stops) : stops;
}

// An optional "Key: value" line between the quest's heading and its first "##" section.
function parseHeaderLine(lines, key) {
  const pattern = new RegExp(`^\\s*${key}:\\s*(.*?)\\s*$`, "i");
  for (const line of lines) {
    if (/^#{1,2}\s/.test(line.trim())) {
      break;
    }
    const match = line.match(pattern);
    if (match) {
      return unescapeMarkdownLine(match[1]);
    }
  }
  return "";
}

// The quest's type from its "Type:" line. Files from before quest types had a Calendar quest
// only by name, so a quest named "Calendar" without a Type line is still a Calendar quest.
function parseType(lines, name) {
  const type = questTypeFromLabel(parseHeaderLine(lines, "Type"));
  if (type) {
    return type;
  }
  return name.trim().toLowerCase() === CALENDAR_QUEST_NAME.toLowerCase()
    ? "calendar"
    : DEFAULT_QUEST_TYPE;
}

function parseQuestLines(lines, name) {
  const { settings, mapSetting } = parseMap(lines);
  const type = parseType(lines, name);
  return {
    type,
    description: parseHeaderLine(lines, "Description"),
    mapSetting,
    settings,
    cards: parseRoute(lines, settings, type),
  };
}

// The text under "### <name>" inside the settings section's "## <section>", up to the next
// heading; null when the heading is missing.
function settingsText(lines, section, name) {
  const sectionStart = lines.findIndex(
    (line) => line.trim().toLowerCase() === `## ${section}`.toLowerCase(),
  );
  if (sectionStart < 0) {
    return null;
  }
  const rest = lines.slice(sectionStart + 1);
  const end = rest.findIndex((line) => /^#{1,2}\s/.test(line.trim()));
  const sectionLines = end < 0 ? rest : rest.slice(0, end);

  const start = sectionLines.findIndex(
    (line) => line.trim().toLowerCase() === `### ${name}`.toLowerCase(),
  );
  if (start < 0) {
    return null;
  }
  const body = sectionLines.slice(start + 1);
  const bodyEnd = body.findIndex((line) => /^#{1,3}\s/.test(line.trim()));
  return (bodyEnd < 0 ? body : body.slice(0, bodyEnd)).join("\n").trim();
}

function parseSettings(lines) {
  return {
    blockerPrompt:
      settingsText(lines, "Prompts", "Blocker") || DEFAULT_APP_SETTINGS.blockerPrompt,
  };
}

/**
 * Parses a quest file into `{ quests, settings }`. Each quest is a `# Name` section holding
 * `## Map` and `## Route`; a file with no quest heading is read as a single quest. The
 * `# Settings` section is read into `settings` (see the top of this file). Throws on invalid
 * input.
 */
export function parseQuestFile(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  const sections = [];
  const outside = []; // lines before the first heading
  let settingsLines = null;
  let current = null;

  for (const line of lines) {
    const heading = line.match(/^#\s+(.+?)\s*$/);
    if (heading && isReservedQuestName(heading[1])) {
      settingsLines = settingsLines || [];
      current = settingsLines;
    } else if (heading) {
      sections.push({ name: heading[1], lines: [] });
      current = sections.at(-1).lines;
    } else {
      (current || outside).push(line);
    }
  }

  if (sections.length === 0) {
    sections.push({ name: "Quest 1", lines: outside });
  }

  const quests = sections.map((section) => {
    try {
      return { name: section.name, ...parseQuestLines(section.lines, section.name) };
    } catch (error) {
      throw new Error(
        sections.length > 1 ? `${section.name}: ${error.message}` : error.message,
      );
    }
  });

  // hasSettings: whether the file has a # Settings section (saving adds one when it doesn't).
  return {
    quests,
    settings: parseSettings(settingsLines || []),
    hasSettings: settingsLines !== null,
  };
}

// The Foreign cell: empty unless the stop links items from other stops.
function serializeParts(parts) {
  return parts && parts.some((part) => part !== OWN_ITEM) ? parts.join(", ") : "";
}

// The Stop cell: the date in an Events quest (empty if the stop has none), the day code in a
// Calendar quest, otherwise the stop's number.
function stopCell(type, card, index) {
  return type === "events" ? card.date || "" : stopLabel(type === "calendar", index);
}

function serializeQuest({ name, type, description, mapSetting, settings, cards }) {
  const rows = cards.map((card, index) => {
    const cells = [
      stopCell(type, card, index),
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
    ...(type && type !== DEFAULT_QUEST_TYPE ? [`Type: ${questTypeLabel(type)}`, ""] : []),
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

function serializeSettings(settings = DEFAULT_APP_SETTINGS) {
  const blockerPrompt = settings.blockerPrompt?.trim() || DEFAULT_APP_SETTINGS.blockerPrompt;
  return [
    `# ${SETTINGS_HEADING}`,
    "",
    "## Prompts",
    "",
    "### Blocker",
    "",
    blockerPrompt,
    "",
  ].join("\n");
}

/** The file's content without the `Saved:` timestamp, for comparing two copies. */
export function serializeQuestsBody(quests, settings) {
  return [...quests.map(serializeQuest), serializeSettings(settings)].join("\n");
}

/** Serializes every quest (its map and route) and the settings into one Markdown file. */
export function serializeQuestsMarkdown(quests, settings) {
  const body = serializeQuestsBody(quests, settings);
  return [`Saved: ${new Date().toISOString()}`, "", body].join("\n");
}
