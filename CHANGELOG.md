# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

The version shown in the app footer comes from `package.json`. To release, bump it
with `npm version <x.y.z> --no-git-tag-version` and add a matching section below.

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
