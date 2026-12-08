// The special "Calendar" quest: one stop per day of a leap year (366 stops, February 29
// included), in date order. Its stops are labeled by a 3-digit day code instead of an index:
//
//   first digit       the month's last digit (January = 1 ... September = 9, October = 0,
//                     November = 1, December = 2)
//   last two digits   the day of the month, plus 50 in November and December so they don't
//                     collide with January and February (January 5 = 105, November 5 = 155)
//
// The code comes from the stop's position, like the usual index: stop 1 is January 1 (101),
// stop 366 is December 31 (281). Stops past the 366th keep their usual index.

export const CALENDAR_QUEST_NAME = "Calendar";

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const CALENDAR_DAYS = DAYS_IN_MONTH.reduce((total, days) => total + days, 0);

export function isCalendarQuest(name) {
  return String(name ?? "").trim().toLowerCase() === CALENDAR_QUEST_NAME.toLowerCase();
}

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
