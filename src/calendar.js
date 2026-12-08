// Quest types, and the dates used by the Calendar and Events types.
//
// Blockers (the default) is an ordinary quest.
//
// Calendar: one stop per day of a leap year (366 stops, February 29 included), in date order.
// Its stops are labeled by a 3-digit day code instead of an index:
//
//   first digit       the month's last digit (January = 1 ... September = 9, October = 0,
//                     November = 1, December = 2)
//   last two digits   the day of the month, plus 50 in November and December so they don't
//                     collide with January and February (January 5 = 105, November 5 = 155)
//
// The code comes from the stop's position, like the usual index: stop 1 is January 1 (101),
// stop 366 is December 31 (281). Stops past the 366th keep their usual index.
//
// Events: each stop can have a date (stored as "yyyy/mm/dd"), and the stops are kept sorted by
// date, undated ones last. A stop's date links the item of that day in the first Calendar quest
// as one of its foreign items.

export const QUEST_TYPES = [
  { value: "blockers", label: "Blockers" },
  { value: "calendar", label: "Calendar" },
  { value: "events", label: "Events" },
];

export const DEFAULT_QUEST_TYPE = "blockers";

// Before quest types, the Calendar quest was the one with this name; such files still load so.
export const CALENDAR_QUEST_NAME = "Calendar";

/** The quest type for a file's "Type:" value, or "" if it is not one. */
export function questTypeFromLabel(label) {
  const value = String(label ?? "").trim().toLowerCase();
  return QUEST_TYPES.some((type) => type.value === value) ? value : "";
}

export function questTypeLabel(value) {
  return QUEST_TYPES.find((type) => type.value === value)?.label ?? QUEST_TYPES[0].label;
}

export function isCalendarQuest(quest) {
  return quest?.type === "calendar";
}

export function isEventsQuest(quest) {
  return quest?.type === "events";
}

/** The first Calendar quest, whose items Events quests link by date, or undefined. */
export function firstCalendarQuest(quests) {
  return quests.find(isCalendarQuest);
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const CALENDAR_DAYS = DAYS_IN_MONTH.reduce((total, days) => total + days, 0);

/** The day code ("101" to "281") for the 0-based day of the year, or "" past the 366th day. */
export function calendarDayCode(index) {
  if (!Number.isInteger(index) || index < 0 || index >= CALENDAR_DAYS) {
    return "";
  }
  let day = index;
  let month = 0;
  while (day >= DAYS_IN_MONTH[month]) {
    day -= DAYS_IN_MONTH[month];
    month += 1;
  }
  const monthNumber = month + 1;
  const dayCode = day + 1 + (monthNumber >= 11 ? 50 : 0);
  return `${monthNumber % 10}${String(dayCode).padStart(2, "0")}`;
}

/**
 * The label for the stop at a 0-based index, as saved in the file: its day code in the Calendar
 * quest, otherwise (and past the calendar's last day) its 1-based index.
 */
export function stopLabel(isCalendar, index) {
  return (isCalendar && calendarDayCode(index)) || String(index + 1);
}

/**
 * The label shown in the app: a day code with a dot after the month digit ("1.05"), otherwise
 * the 1-based index, zero-padded to two digits.
 */
export function displayStopLabel(isCalendar, index) {
  const code = isCalendar && calendarDayCode(index);
  return code ? formatDayCode(code) : String(index + 1).padStart(2, "0");
}

/** A day code as shown in the app, with a dot after the month digit: "105" -> "1.05". */
export function formatDayCode(code) {
  return `${code[0]}.${code.slice(1)}`;
}

// ---- Event dates ("yyyy/mm/dd") ----

function dateParts(date) {
  const match = String(date ?? "").match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  return match ? { year: +match[1], month: +match[2], day: +match[3] } : null;
}

/**
 * Reads a date written as yyyy/mm/dd or yyyy-mm-dd (as a date input gives it), with or without
 * leading zeros, into "yyyy/mm/dd". Returns "" if it is not a real date.
 */
export function parseEventDate(text) {
  const match = String(text ?? "").trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!match) {
    return "";
  }
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return "";
  }
  return `${match[1]}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

/** "yyyy/mm/dd" -> "yyyy-mm-dd", the value of a date input. */
export function eventDateInputValue(date) {
  return dateParts(date) ? date.replaceAll("/", "-") : "";
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The full date as shown in the app: "2026/01/03" -> "2026/1/3 Sat". */
export function formatEventDate(date) {
  const parts = dateParts(date);
  if (!parts) {
    return "";
  }
  const { year, month, day } = parts;
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${year}/${month}/${day} ${weekday}`;
}

/** The short date for a stop's label: "2026/01/03" -> "1/3". */
export function shortEventDate(date) {
  const parts = dateParts(date);
  return parts ? `${parts.month}/${parts.day}` : "";
}

/** The 0-based day of the (leap) year for a date, which is its stop in the Calendar quest. */
export function calendarDayIndex(date) {
  const parts = dateParts(date);
  if (!parts) {
    return -1;
  }
  let index = parts.day - 1;
  for (let month = 0; month < parts.month - 1; month += 1) {
    index += DAYS_IN_MONTH[month];
  }
  return index;
}

/** Stops sorted by date, earliest first; undated stops go last, keeping their order. */
export function sortByDate(cards) {
  return [...cards].sort((first, second) => {
    if (!first.date || !second.date) {
      return (first.date ? 0 : 1) - (second.date ? 0 : 1);
    }
    return first.date < second.date ? -1 : first.date > second.date ? 1 : 0;
  });
}
