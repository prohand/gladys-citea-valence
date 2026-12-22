# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the Citéa Valence integration, created from the Gladys JavaScript template.
- Next departures of the followed Citéa stops: theoretical timetables (GTFS open data) corrected by the real-time feed (GTFS-Realtime), with delays and canceled buses. One device per stop.
- "Citéa network" device: disruptions in progress, latest disruption and buses running.
- Scene triggers: bus approaching, bus delayed, bus canceled, new disruption.
- Scene actions: get the next bus of a stop, get the disruptions.
- "Next departures" dashboard widget, with a refresh button.
- Configuration actions: test the connection, search a stop.
- Documentation in English, French, German and Spanish.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).
- Manifest: the integration only uses the cloud (`transports: ["cloud"]`), is limited to France (`countries: ["FR"]`, Gladys 5.3.0 or later) and its texts are written in English, French, German and Spanish.

### Removed

- The demo devices, the Open-Meteo example and their actions, scene declarations and widget from the template.

[Unreleased]: https://github.com/prohand/gladys-citea-valence/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-citea-valence/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-citea-valence/releases/tag/v1.1.0
