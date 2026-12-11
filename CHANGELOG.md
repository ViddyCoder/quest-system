# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

The version shown in the app footer comes from `package.json`. To release, bump it
with `npm version <x.y.z> --no-git-tag-version` and add a matching section below.

## [1.5.0] - 2026-12-10

### Added

- The quest file has a `# Settings` section holding `## Prompts` and `### Blocker`. The text
  under `### Blocker` is the system prompt used to generate blockers, so you can change how
  blockers are written by editing quest.md. It can span several lines and paragraphs.
- A Prompt button next to Refine opens the blocker prompt for editing in the app, with a
  "Reset to default" button. The prompt is shared by every quest and saved in `# Settings`.
- A Hint button next to Refine opens a hint field for the stop. While it is open and has
  text, generating a blocker follows the hint closely, overriding the prompt where they
  conflict. Hints are kept only until the page is reloaded.
- Saving adds the `# Settings` section, with the default blocker prompt, to a quest file that
  doesn't have one, including a synced file that is otherwise up to date.

### Changed

- "Settings" is reserved: a `# Settings` heading is never read as a quest, and a quest can't
  be renamed to "Settings".

## [1.4.9] - 2026-12-09

### Added

- Clicking a stop in the route list shows a pencil button on it. The pencil opens the editing
  card for that stop and scrolls up to it.

### Changed

- Opening the editing card with Edit (or the pencil) no longer puts the cursor in the item
  field. Inserting stops still does.

## [1.4.8] - 2026-12-09

### Added

- A Refine button next to Generate Blocker. It copy-edits the current blocker for clarity,
  readability, cadence and vocabulary, keeping it within 30 words. Undo puts back the text it
  replaced.

### Changed

- Generate Blocker's prompt is tighter: the second sentence only names the next item and says
  how it gets past the obstacle, and the model is asked to avoid adjectives.

## [1.4.7] - 2026-12-09

### Added

- The navigator's editing card stays open across reloads. Whether it is open is remembered for
  each quest, alongside the current stop.
- The route list keeps its scroll position across reloads, for each quest. A quest with no saved
  position opens the list at its current stop, as before.
- With the editing card open, the route navigator also appears below it, so moving to the next
  stop after an edit doesn't need a scroll back up.

## [1.4.6] - 2026-12-08

### Added

- The editing card has a "Cleared by:" field under the blocker for the next stop's item, so the
  item that clears the blocker can be written or changed without leaving the current stop. When
  the next stop has foreign items, its compound name is shown below the field.
- Update the blocker generator to be more memorable.

## [1.4.5] - 2026-12-08

### Changed

- Calendar day codes are now four digits, MMDD: the month (01 to 12) then the day (01 to 31).
  November 12 is 1112, replacing 162; January 5 is 0105, replacing 105. The app shows them with a
  dot between month and day (11.12, 01.05), and the Stop column of a Calendar quest stores them
  without it. Calendar stops are still dated by their position, so existing files load
  unchanged and get the new codes when next saved.
- The guide's day code section describes the new codes.

## [1.4.4] - 2026-12-08

### Changed

- The bottom of a stop's editing card has Insert item after on the left and Delete and a new Done
  button on the right. Done closes the editor, like Done in the route navigator. The insert form
  opens below these buttons.
- After inserting stops, the first new stop opens in the editor with its item field focused,
  ready to fill in. This applies to all three ways of inserting: Insert in the navigator, Insert
  item after and Insert above.
- The editing card shows the notes first, above the item (and below the date in an Events quest).

## [1.4.3] - 2026-12-08

### Changed

- In Events quests, linking a date's Calendar item no longer sets the stop's setting: not when a
  date is picked, not when a stop is inserted by date, and not when hand-written stops are linked
  on load. Adding a foreign item by hand still moves the stop to the matching grid cell.

## [1.4.2] - 2026-12-08

### Added

- Events quests have a "Newest first" checkbox above the route list. It lists the dated stops
  latest first (undated stops stay last) and is remembered for each quest. It changes only the
  display: the stops stay in date order in the file and in the navigator.

## [1.4.1] - 2026-12-08

### Changed

- Events quests show their stops in a compact format, in the route list and the current stop
  card: "2026/1/3 Sat - Item - Setting" on one line, then the blocker and the notes on their own
  lines when there are any.

## [1.4.0] - 2026-12-08

### Added

- Quest types: a Type dropdown in the open quest card offers Blockers (the default, an ordinary
  quest), Calendar and Events. The type is saved as a `Type:` line under the quest's heading.
- Events quests:
  - Each stop's editing card has a date picker. Setting a date links that day's item from the
    first Calendar quest as a foreign item (replacing the previous date's item), without changing
    the stop's own item, and moves the stop to the same grid cell as that day's stop.
  - Stops are kept sorted by date, undated stops last, and show the full date in their summary,
    for example "2026/1/3 Sat". Dates are saved as yyyy/mm/dd in the Stop column.
  - Inserting asks for a date instead of item names, and adds one stop with that date in its place
    by date.
  - Stops added by editing the file by hand are linked to their day's Calendar item when the file
    loads, and take that day's grid cell if their Setting is empty.
- The guide explains quest types and the Events quest.

### Changed

- The Calendar quest is chosen by type instead of by name. A quest named "Calendar" in a file
  from before quest types still loads as a Calendar quest.

### Fixed

- "+ New quest" could open the first quest instead of the new one, after the app had been
  hot-reloaded during development: the new quest got the same id as the first. Stops could
  collide the same way. Ids now come from one shared generator that can't repeat them.
- Insert (in the navigator and the editing card) was unavailable for a stop without its own item,
  such as an Events stop named only by its date's Calendar item. A stop with a foreign item or a
  date can now have items inserted after it, and the insert form names it by its compound item.

## [1.3.1] - 2026-12-08

### Added

- An Insert button next to Edit in the route navigator opens the form for adding items after the
  current stop, without opening the editor. The new items go in the same way as with "Insert item
  after".

### Changed

- The in-app guide explains the Calendar quest: its day codes, and how to date a stop by using
  a Calendar item as a foreign item.
- Adding a foreign item moves the stop to the same grid cell on its own map as the foreign
  item's stop has on its map. The setting can still be changed afterwards.

## [1.3.0] - 2026-12-08

### Added

- Calendar quest: a quest named "Calendar" holds one stop per day of the year (366, with
  February 29), in date order. Each stop is labeled by a 3-digit day code instead of its index,
  both in the app and in the Stop column of the saved file. The first digit is the month's last
  digit (October is 0, November 1, December 2), and the last two are the day of the month, plus
  50 in November and December. For example, January 5 is 105 and November 5 is 155. The app shows
  the code with a dot after the month digit (1.05, 1.55); the file stores it without one.
- A stop that uses an item from the Calendar quest as a foreign item shows that day's code after
  its position in the stop summary, for example "STOP 07 · 1.05".

## [1.2.1] - 2026-12-08

### Changed

- Stops in a quest file are ordered by their row in the route table. The Stop number is now only
  a label, rewritten on save, so reordering by hand means moving rows. Rows with a blank or
  non-numeric Stop cell are no longer dropped.
- After inserting items, the first new stop becomes the current stop, and the route list scrolls
  to it.

## [1.2.0] - 2026-12-07

### Added

- In-app guide: a ? button next to "The Quest System" opens a guide to building and using a
  quest. It closes with ×, Escape or a click outside, and works offline in the installed app.

### Changed

- The quest name and description, and the map name and setting, show as plain text until their
  card is clicked, then become editable. Enter or ✓ saves, Escape cancels, and clicking or tabbing
  away closes the card.
- An empty quest description is hidden until the quest card is opened, which offers to add one.
- Copy map and Suggest Layout appear only while the map card is open.
- The file controls collapse to a one-line summary. They open by themselves when there is a file
  problem, such as a sync conflict, lost file access or a save error.

## [1.1.1] - 2026-12-07

### Added

- Installable app with offline mode: Quest Maker can be installed from Chrome (including on
  Android) and opens without a connection once it has loaded.
- Update check: the footer has a "Check for updates" button, the app also checks hourly and when
  it comes back to the foreground, and a prompt offers to reload when a new version is ready.
- App icons, used for the installed app and the browser tab.

### Changed

- The stop summary (current stop card and route list) shows the item and setting side by side on
  top, with the blocker and notes side by side below.
- Deleting a stop or quest whose item other stops use as a foreign item now gives those stops
  their compound name as their own item, without foreign items, instead of leaving a missing
  item. Deleting a quest now warns how many stops in other quests this affects.
- Generated blockers are written as a two-sentence lock-and-key puzzle premise: the setting, the
  goal and the obstacle, then "You need" the next item and how it gets past the obstacle.

## [1.1.0] - 2026-12-07

### Changed

- Overhauled the UI:
  - Navigation buttons and the current stop's details are now separate cards.
  - Edit in the route navigator opens the current stop's editing card directly under the
    navigation buttons, instead of scrolling down to it. The button becomes Done while it is open,
    and the editor follows the navigator to other stops.
  - The route list shows compact, read-only stops laid out like the current stop card. Clicking
    one selects it in the navigator (and the editor, if open). All editing happens in the editor.
  - Deleting a stop uses a Delete button at the bottom of its editing card, replacing the × in
    the corner.
- Foreign items can now come from other stops in the same quest, not only from other quests.

## [1.0.5] - 2026-12-07

### Added

- App version shown at the bottom of the main app, read from `package.json`.
- Quest descriptions.
- Undo for blocker changes.
- Item suggestions, and foreign item search that also matches notes, with a new search button.
- Insert form for adding items before the first stop.
- "Last" button in route navigation.
- Copy map button.
- Active item name shown in the map.
- Auto-growing text areas.
- The `api.key` file is remembered between sessions.

### Changed

- Improved quest syncing.
- Refined the LLM prompt for item context.
- Updated item field and item display styles.
- The `api.key` file picker no longer filters by file type.

### Fixed

- Blockers could be deleted unintentionally.
