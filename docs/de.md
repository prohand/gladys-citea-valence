# Citéa Valence

Die nächsten Abfahrten der **Citéa**-Busse (das Netz von Valence Romans Mobilités in Valence, Romans und Umgebung, Frankreich) in Gladys: Fahrpläne in Echtzeit korrigiert, Verspätungen, entfallene Busse und Störungen.

Die Integration liest die **offenen Daten**, die Valence Romans Mobilités auf [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ce-jeu-de-donnees-contient-la-liste-des-arrets-des-horaires-et-des-parcours-theoriques-du-reseau-de-transport-urbain-et-interurbain-de-vrm) veröffentlicht: kein Konto und kein API-Schlüssel nötig.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Citéa Valence** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

Beim ersten Start lädt die Integration die Fahrpläne des Netzes herunter (etwa zehn Megabyte). Sie behält sie dann in ihrem Datenvolume und lädt sie nur erneut herunter, wenn das Netz neue Fahrpläne veröffentlicht (einmal täglich geprüft).

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **Haltestellen** (Pflichtfeld): die zu verfolgenden Haltestellen, durch Kommas getrennt, z. B. `Pôle Bus, Victor Hugo`. Akzente und Groß-/Kleinschreibung spielen keine Rolle. Die Schaltfläche **Haltestelle suchen** liefert den genauen Namen einer Haltestelle aus einem Teil davon. Haben zwei Haltestellen denselben Namen (es gibt eine Haltestelle Libération in Valence und eine in Romans), zeigt die Suche auch ihre ID (`1:L_LIB10`): Geben Sie diese ID ein, um nur eine davon zu verfolgen.
- **Linien**: um nur bestimmte Linien zu behalten, z. B. `C1, C3`. Leer: alle Linien.
- **Angezeigte Abfahrten**: die Anzahl der Abfahrten in der Funktion „Next departures“ (standardmäßig 5).
- **„Bus naht“ (min)**: die Frist des Auslösers „Bus naht“ (standardmäßig 5 Minuten).
- **Verspätungsschwelle (min)**: die Verspätung, ab der der Auslöser „Bus verspätet“ auslöst (standardmäßig 5 Minuten).
- **Aktualisierungsintervall (s)**: wie oft die Echtzeitdaten gelesen werden (standardmäßig 60 Sekunden, mindestens 30).

Speichern Sie und klicken Sie dann auf **Verbindung testen**: Die Meldung nennt die Anzahl der in Echtzeit verfolgten Fahrten, die Anzahl der fahrenden Busse und die gefundenen (oder nicht gefundenen) Haltestellen.

## Geräte

Fügen Sie die Geräte im Reiter **Erkennung** der Integration hinzu:

- **Ein Gerät pro verfolgter Haltestelle** („Citéa Pole Bus“…):
  - **Next departure**: die nächste Abfahrt, in Minuten;
  - **Next departure line**: ihre Linie und ihr Ziel, z. B. `C1 → Valence Valensolles`;
  - **Next departure delay**: ihre Verspätung in Minuten (negativ bei Verfrühung, 0 ohne Echtzeitdaten);
  - **Following departure** und **Following departure line**: die darauffolgende Abfahrt;
  - **Next departures**: die Liste der nächsten Abfahrten als Text.
- **Citéa network**: die Anzahl der **aktuellen Störungen**, der Titel der **letzten Störung** und die Anzahl der **fahrenden Busse**.

Ein entfallener Bus zählt nie als nächste Abfahrt. Die Endhaltestelle einer Fahrt ist keine Abfahrt: Ein Bus, der seine Fahrt an der Haltestelle beendet, erscheint nicht.

## Szenen und Dashboards

### Auslöser

Alle Auslöser lassen sich nach **Haltestelle** und **Linie** (genaue Nummer, z. B. `C1`) filtern:

- **Bus naht**: Ein Bus fährt innerhalb der eingestellten Minuten an einer verfolgten Haltestelle ab. Um rechtzeitig loszugehen: „Wenn der C1 in 5 Minuten am Pôle Bus abfährt, die Flurlampe blinken lassen“.
- **Bus verspätet**: Ein Bus hat mindestens die eingestellte Verspätung.
- **Bus entfällt**: Eine Abfahrt der nächsten zwei Stunden entfällt.
- **Neue Störung**: Citéa veröffentlicht eine neue Störung (Bauarbeiten, Umleitung…). Störungen, die beim Start der Integration bereits bestehen, lösen nicht aus.

Jeder Auslöser löst einmal pro Bus aus. Die Szene erhält die Variablen **Haltestelle**, **Linie**, **Ziel**, **Minuten bis zur Abfahrt**, **Abfahrtszeit**, **planmäßige Zeit** und **Verspätung**; bei einer Störung: **Linie**, **betroffene Linien**, **Titel** und **Beschreibung**.

### Aktionen

- **Nächsten Bus abrufen**: für eine Haltestelle (und optional eine Linie) die Minuten bis zur Abfahrt, die Linie, das Ziel, die Uhrzeit, die Verspätung und ob die Uhrzeit aus den Echtzeitdaten stammt. Ideal für eine Morgennachricht: „Der nächste C1 fährt in 7 Minuten“. Die Ausgabe **Bus gefunden** ist falsch, wenn kein Bus erwartet wird.
- **Störungen abrufen**: die Anzahl und die Liste der aktuellen Störungen im ganzen Netz oder auf einer Linie.

### Widget

Das Widget **Nächste Abfahrten** zeigt die Abfahrtstafel einer Haltestelle (der ersten verfolgten oder der in den Widget-Einstellungen gewählten): den nächsten Bus groß, dann die Liste der Abfahrten mit Linie, Ziel, Uhrzeit, Verspätung (orange über der Schwelle) und die entfallenen Busse (rot). Es zeigt außerdem die Anzahl der aktuellen Störungen und die Uhrzeit der letzten Echtzeitdaten. Die Schaltfläche **Aktualisieren** liest die Echtzeitdaten sofort neu.

## Daten und Grenzen

- Die Fahrpläne stammen aus dem GTFS-Datensatz von Valence Romans Mobilités, die Echtzeit aus seinen GTFS-Realtime-Feeds. Beide werden auf dem nationalen französischen Zugangspunkt für Verkehrsdaten (transport.data.gouv.fr) veröffentlicht.
- Die Echtzeit deckt nur die Fahrten ab, die das Netz bereits verfolgt, meist die nächste Stunde. Darüber hinaus gelten die Fahrpläne.
- Antwortet die Echtzeit nicht, arbeitet die Integration mit den Fahrplänen weiter und der Konfigurationsbildschirm meldet das Problem.
- Die Integration nutzt nur das Internet (keine lokale Verbindung) und dient nur in Frankreich.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-citea-valence/issues).
