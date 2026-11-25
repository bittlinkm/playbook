# Guidelines

Geladene Guidelines für das Playbook. Agents lesen daraus, aktualisiert wird von Hand.

## Aktualisieren

```powershell
node $HOME\.playbook\guidelines\sync.js
```

Der erste Lauf klont, jeder weitere holt nur Neues. Am besten einmal pro Woche und vor einer neuen Story. Kommt eine Anmeldung für den Git-Server, selbst anmelden.

Danach:

1. Ausgabe lesen, die ganze Änderungsliste: auch normale Texte steuern den Agent. Mit `!` markierte Dateien zuerst ansehen, darunter sind Skills und Code.
2. Agent neu starten, laufende Sessions kennen den neuen Stand eventuell nicht.

Änderung ansehen, zum Beispiel:

```powershell
git -C $HOME\.playbook\guidelines\agent-skills log -p -3
```

In den Klonen wird nur gelesen: nichts bearbeiten, nichts pushen. Das Skript setzt dafür eine ungültige Push-Adresse, `git push` schlägt in den Klonen fehl.

## Inhalt

| Pfad | Zweck |
|---|---|
| `sync.js` | Klont und aktualisiert die Guidelines |
| `sync.test.js` | Tests dazu |
| `sources.example.json` | Vorlage für `sources.json` |
| `sources.json` | Quellen und Branches, lokal, nie committen |
| `.state.json` | Letzter erfolgreicher Stand, schreibt das Skript |
| alle anderen Ordner | Klone, lokal, nie committen |

Git ignoriert hier alles außer den ersten drei Dateien und dieser README.

## Neuer Rechner

Voraussetzungen: Git, Node.js (getestet mit 22), Zugriff auf die Quellen.

Zuerst das Playbook klonen (siehe README eine Ebene höher), dann:

```powershell
Copy-Item $HOME\.playbook\guidelines\sources.example.json $HOME\.playbook\guidelines\sources.json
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
node --test $HOME\.playbook\guidelines\sync.test.js
```
