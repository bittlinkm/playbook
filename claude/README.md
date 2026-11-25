# Claude-Anschluss

Hooks, die Regeln aus dem Playbook in Claude Code durchsetzen. `~/.claude/settings.json` startet sie über `~/.claude/hooks/playbook-hook.js`. Fehlt das Playbook, laufen sie nicht.

| Hook | Wann | Wirkung |
|---|---|---|
| `command-guard.js` | vor Bash und PowerShell | fragt vor Force-Push, Push auf `main` oder `dev`, Löschen von Branches auf dem Server, PR-Merge und Deployment |
| `secret-guard.js` | vor Lesen, Schreiben, Suchen und Shell | blockiert das Lesen von `.env`, `.dev.vars`, Schlüsseln und Zertifikaten, fragt vor dem Schreiben. Beispieldateien bleiben frei. |
| `format-hook.js` | nach Edit und Write | formatiert die Datei mit dem installierten Prettier des Projekts, nur wenn dessen Script `format:check` Prettier nutzt |

Die Hooks fangen Versehen ab und sind kein Schutz gegen Absicht: Befehle in Skriptdateien, Aliase und Variablen erkennen sie nicht. Eine Suche über einen ganzen Ordner ohne Dateifilter und MCP-Werkzeuge prüft `secret-guard.js` nicht. `format-hook.js` lädt die Prettier-Konfiguration des Projekts, und die kann Code enthalten.

Zwei Hooks bleiben in `~/.claude/hooks`, weil sie auch ohne Playbook wirken müssen: `playbook-status.js` meldet ein fehlendes Playbook, `test-lock-hook.js` schützt gesperrte Tests.

```powershell
node --test (Get-ChildItem $HOME\.playbook\claude\hooks\*.test.js).FullName
```
