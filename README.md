# Playbook

Agentenneutrale Arbeitsweise für die Entwicklung: Prozess, Gates und Themenregeln. Jeder Agent bekommt nur einen Verweis auf dieses Repo und liest die Datei, die zum Thema passt.

## Guidelines aktualisieren

```powershell
node $HOME\.playbook\sync.js
```

Der erste Lauf klont, jeder weitere holt nur Neues. Am besten einmal pro Woche und vor einer neuen Story. Kommt eine Anmeldung für den Git-Server, selbst anmelden.

Danach:

1. Ausgabe lesen. Mit `!` markierte Dateien (Skills, Hooks, Skripte, Vorlagen) vor der Nutzung ansehen, sie steuern den Agent oder enthalten Code.
2. Agent neu starten, laufende Sessions kennen den neuen Stand eventuell nicht.

Änderung ansehen, zum Beispiel:

```powershell
git -C $HOME\.playbook\guidelines\agent-skills log -p -3
```

In `guidelines/` wird nur gelesen: nichts bearbeiten, nichts pushen.

## Inhalt

| Pfad | Zweck |
|---|---|
| `AGENTS.md`, `process/`, `topics/` | Regeln, im Aufbau |
| `sync.js` | Klont und aktualisiert die Guidelines |
| `sync.test.js` | Tests dazu |
| `sources.example.json` | Vorlage für `sources.json` |
| `sources.json` | Quellen und Branches, lokal, nie committen |
| `.state.json` | Letzter erfolgreicher Stand, schreibt das Skript |
| `guidelines/` | Klone, lokal, nie committen |

Agents lesen, was hier ausgecheckt ist, auch einen Feature-Branch.

## Neuer Rechner

Voraussetzungen: Git, Node.js (getestet mit 22), Zugriff auf die Quellen.

```powershell
git clone https://github.com/bittlinkm/playbook.git $HOME\.playbook
```

```powershell
Copy-Item $HOME\.playbook\sources.example.json $HOME\.playbook\sources.json
```

Danach in `sources.json` die echten Quellen eintragen und `sync.js` starten.

## Branch einer Quelle wechseln

`branch` in `sources.json` ändern und `sync.js` starten. Nötig zum Beispiel, wenn ein Branch gemergt und gelöscht wurde.

## Wenn etwas nicht klappt

Bei einem Problem bleibt der alte Stand erhalten.

| Meldung | Was tun |
|---|---|
| `Branch … nicht abrufbar` | Internet, Anmeldung und Branchnamen prüfen. Branch gemergt und gelöscht? Dann `branch` ändern. |
| `lokale Änderungen im Klon` | `git -C <Klon> status` ansehen. |
| `kein Fast-Forward möglich` | Verlauf wurde umgeschrieben. Beim Eigentümer der Quelle nachfragen, bevor du neu klonst. |
| `origin des Klons passt nicht` | URL in `sources.json` wurde geändert. Prüfen, welche stimmt. |
| `ist aber kein Git-Klon` | Am Zielort liegt ein anderer Ordner. Umbenennen. |
| `sources.json nicht lesbar` | Datei fehlt oder ist kein gültiges JSON. |

## Tests

```powershell
node --test $HOME\.playbook\sync.test.js
```
