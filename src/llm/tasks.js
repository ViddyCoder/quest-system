// The LLM tasks the editor uses, independent of which model runs them. Both the dev server
// (local OpenAI-compatible model, see vite.config.js) and the browser's Claude adapter
// (src/llm/claude.js) build the same prompts and read replies with the same parsers.
//
// A "complete" function runs one request: complete({ system, user, maxTokens }) resolves to
// { content, reasoning } (reasoning is optional text some local models return separately).

export class TaskError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function getSetting({ content, reasoning }, settings) {
  const text = content?.trim();
  if (text) {
    const match = settings.find(
      (setting) => setting.toLowerCase() === text.replace(/[.,"'`]/g, "").trim().toLowerCase(),
    );
    if (match) {
      return match;
    }

    const contentMatches = settings.filter((setting) =>
      new RegExp(`\\b${setting.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text),
    );
    if (contentMatches.length === 1) {
      return contentMatches[0];
    }
  }

  const explicitSelections = [
    ...(reasoning || "").matchAll(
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

function getBlocker({ content, reasoning }) {
  const text = content?.trim();
  if (text) {
    const blocker = text
      .replace(/^FINAL BLOCKER\s*:\s*/i, "")
      .replace(/^["'“]|["'”]$/g, "")
      .trim();
    return /^(?:<[^>]+>|\[[^\]]+\]|(?:the )?blocker(?: text)?)[.!?]?$/i.test(blocker)
      ? null
      : blocker;
  }

  const finalBlockers = [
    ...(reasoning || "").matchAll(
      /(?:FINAL BLOCKER|final (?:answer|blocker))\s*[:=-]\s*["'“]?(.+?)["'”]?\s*(?:\r?\n|$)/gi,
    ),
  ];

  return finalBlockers.at(-1)?.[1]?.trim() || null;
}

// Reads nine distinct location names from a reply listing one per line (numbered,
// bulleted or plain). Falls back to a single comma-separated line.
function getLayout({ content }) {
  const text = content?.trim() || "";
  const clean = (value) =>
    value
      .replace(/^\s*(?:\d+\s*[.):-]|[-*•])\s*/, "")
      .replace(/\*\*|__|`/g, "")
      .replace(/^["'“]|["'”.]$/g, "")
      .trim();

  let names = text.split(/\r?\n/).map(clean).filter(Boolean);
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

// Reads one short item name from a reply: the first non-empty line, without list markers,
// labels, quotes, formatting or a trailing full stop.
function cleanItem(line) {
  const item = line
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:\d+\s*[.):-]|[-*•])\s*/, "")
    .replace(/^(?:suggested )?item\s*:\s*/i, "")
    .replace(/^[*_]+|[*_]+$/g, "")
    .replace(/[.!]$/, "")
    .replace(/^["'“]|["'”]$/g, "")
    .replace(/[.!]$/, "")
    .trim();
  return item && item.length <= 60 ? item : "";
}

// Reads up to `count` distinct item names from a reply listing one per line (numbered,
// bulleted or plain), falling back to a single comma-separated line.
function getItems({ content }, count) {
  let lines = (content || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  if (lines.length === 1) {
    lines = lines[0].split(",");
  }

  const items = [];
  for (const item of lines.map(cleanItem)) {
    if (item && !items.some((existing) => existing.toLowerCase() === item.toLowerCase())) {
      items.push(item);
    }
  }
  return items.slice(0, count);
}

export const ITEM_CHOICES = 5;

// The default system prompt for blockers; a quest file's # Settings section can replace it.
export const DEFAULT_BLOCKER_PROMPT =
  "Write a two-sentence lock-and-key puzzle premise, in the style of an adventure-game objective hint. Sentence 1 names a setting, a goal (itemA), and an obstacle that can be cleared by itemB. Sentence 2 starts with 'You need' and names itemB and says what it will do to get past the obstacle. Use second person and present tense. Avoid adjectives. " +
  "Reply under 30 words in total. " +
  "The more ridiculous the situation is, the better: itemA is available but due to arbitrary preferences, it must be changed or conveyed with itemB. itemA is guarded by someone who makes unreasonable demands for itemB. itemA is blocked by a task that requires itemB to complete. itemA demands itemB to be used in a specific way.";

// Added to the blocker prompt when the user gives a hint.
const HINT_INSTRUCTION =
  "IMPORTANT: The user has given a Hint for this puzzle premise. Build the puzzle premise around the Hint: " +
  "use its idea, characters, and obstacle as closely as possible. Where the Hint " +
  "conflicts with the instructions above, follow the Hint. Keep the length limit and reply " +
  "with only the puzzle premise text.";

const TASKS = {
  item: {
    validate: ({ notes }) =>
      typeof notes !== "string" || !notes.trim() ? "Notes are required to suggest an item" : "",
    request: ({ notes }) => ({
      system:
        "You suggest items for the stops of an adventure quest. Based on the notes for a stop, " +
        `suggest ${ITEM_CHOICES} different concrete, physical items that a player could find and carry. ` +
        "Reply with exactly one item name per line, each one to three words, with no numbering, " +
        "no explanation and no formatting.",
      user: `Notes: ${notes.trim()}`,
      maxTokens: 3000,
    }),
    parse: (reply) => {
      const items = getItems(reply, ITEM_CHOICES);
      return items.length > 0 && { items };
    },
    failure: "The model did not return any items. Try suggesting again.",
  },

  placement: {
    validate: ({ item, settings }) =>
      !item || !Array.isArray(settings) || settings.length === 0
        ? "An item and a non-empty settings list are required"
        : "",
    request: ({ item, settings }) => ({
      system:
        "Choose the single setting that best fits the item from the provided list. " +
        "Reply with only the exact setting name, with no explanation.",
      user:
        `For this item presented, which setting am I most likely to find it among this list of settings?\n` +
        `Item: ${item}\nSettings: ${settings.join(", ")}`,
      maxTokens: 3000,
    }),
    parse: (reply, { settings }) => {
      const setting = getSetting(reply, settings);
      return setting && { setting };
    },
    failure:
      "The model did not return a setting from the map. Try generating placement again.",
  },

  blocker: {
    validate: ({ item, nextItem, setting }) =>
      !item || !nextItem || !setting ? "Current item, next item, and setting are required" : "",
    // prompt: the Blocker prompt from the quest file's # Settings section, if any.
    // hint: the user's idea for this blocker, which the reply must be built around.
    request: ({ item, nextItem, setting, prompt, hint }) => {
      const system = (typeof prompt === "string" && prompt.trim()) || DEFAULT_BLOCKER_PROMPT;
      const user = `itemA: ${item}\nitemB: ${nextItem}\nSetting: ${setting}`;
      const userHint = typeof hint === "string" ? hint.trim() : "";
      return {
        system: userHint ? `${system}\n\n${HINT_INSTRUCTION}` : system,
        user: userHint ? `${user}\nHint: ${userHint}` : user,
        maxTokens: 3000,
      };
    },
    parse: (reply) => {
      const blocker = getBlocker(reply);
      return blocker && { blocker };
    },
    failure: "The model did not return a blocker. Try generating it again.",
  },

  // Refine: copy-edits a blocker for clarity, readability, cadence and vocabulary.
  refine: {
    validate: ({ text }) =>
      typeof text !== "string" || !text.trim() ? "Text to refine is required" : "",
    request: ({ text }) => ({
      system:
        "You are a copy editor. Refine the given text, " +
        "improving clarity, readability, cadence, and vocabulary. Reply with only the corrected text, with no " +
        "explanation, quotes or formatting. Stay within 30 words.",
      user: text.trim(),
      maxTokens: 3000,
    }),
    parse: (reply) => {
      const blocker = getBlocker(reply);
      return blocker && { blocker };
    },
    failure: "The model did not return the refined text. Try refining it again.",
  },

  layout: {
    validate: ({ mapSetting }) =>
      typeof mapSetting !== "string" || !mapSetting.trim() ? "A map setting is required" : "",
    request: ({ mapSetting }) => ({
      system:
        "You design maps for adventure quests. Given a map's setting, lay out a 3 x 3 grid " +
        "of nine distinct locations found in that setting. Neighbouring cells should make " +
        "sense next to each other. Give each location a short name of one to three words. " +
        "Reply with exactly nine lines, one location name per line, in reading order " +
        "(top-left to bottom-right), with no numbering and no explanation.",
      user: `Map setting: ${mapSetting.trim()}`,
      maxTokens: 3000,
    }),
    parse: (reply) => {
      const settings = getLayout(reply);
      return settings && { settings };
    },
    failure:
      "The model did not return nine distinct locations. Try suggesting a layout again.",
  },
};

export const TASK_NAMES = Object.keys(TASKS);

/**
 * Runs a task with the given model adapter and returns its result object
 * ({ setting } | { blocker } | { settings }). Throws TaskError with an HTTP-style status.
 */
export async function runTask(name, payload, complete) {
  const task = TASKS[name];
  if (!task) {
    throw new TaskError(`Unknown task: ${name}`, 404);
  }

  const invalid = task.validate(payload || {});
  if (invalid) {
    throw new TaskError(invalid, 400);
  }

  const reply = await complete(task.request(payload));
  const result = task.parse(reply || {}, payload);
  if (!result) {
    throw new TaskError(task.failure, 502);
  }
  return result;
}
