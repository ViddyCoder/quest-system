# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

The version shown in the app footer comes from `package.json`. To release, bump it
with `npm version <x.y.z> --no-git-tag-version` and add a matching section below.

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
