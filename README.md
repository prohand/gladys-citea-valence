# Citéa Valence

Next departures of the Citéa buses (Valence Romans Mobilités, France) in [Gladys Assistant](https://gladysassistant.com): timetables corrected in real time, delays, canceled buses and disruptions.

_Prochains passages des bus Citéa à Valence et Romans dans Gladys, en temps réel._

An external integration built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js). It reads the [Citéa open data](https://transport.data.gouv.fr/datasets/ce-jeu-de-donnees-contient-la-liste-des-arrets-des-horaires-et-des-parcours-theoriques-du-reseau-de-transport-urbain-et-interurbain-de-vrm) (GTFS and GTFS-Realtime): no account, no API key.

- One device per followed stop: next and following departures (minutes, line, destination, delay), list of the next departures.
- A "Citéa network" device: disruptions in progress, buses running.
- Scene triggers (bus approaching, delayed, canceled, new disruption), scene actions (next bus, disruptions) and a "Next departures" dashboard widget.

## Install

From Gladys: **Integrations** → external integrations store → **Citéa Valence** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

`CITEA_DATA_DIR` sets where the timetable is kept when running outside Docker (`/data` by default).

Edit in the browser: https://github.dev/prohand/gladys-citea-valence · Open in a codespace: https://codespaces.new/prohand/gladys-citea-valence

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-citea-valence:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
