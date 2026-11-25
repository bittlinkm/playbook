# Playbook

Agentenneutrale Arbeitsweise für die Entwicklung: Prozess, Gates und Themenregeln. Jeder Agent bekommt nur einen Verweis auf dieses Repo und liest die Datei, die zum Thema passt.

| Pfad | Inhalt |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Regeln, die immer gelten, und der Wegweiser |
| `process/` | Die 6 Schritte mit Gates |
| `topics/` | Regeln je Thema |
| `tests/` | Prüft Verweise, Vollständigkeit und dass nichts aus den Guidelines kopiert ist |
| `tools/test-lock.js` | Sperrt freigegebene Tests bis zum Ende der Story: `lock <story> <dateien>`, `status`, `unlock` |
| [`guidelines/`](guidelines/README.md) | Geladene Guidelines und das Skript zum Aktualisieren |

Guidelines aktualisieren:

```powershell
node $HOME\.playbook\guidelines\sync.js
```

Agents lesen, was hier ausgecheckt ist, auch einen Feature-Branch.

Neuer Rechner: klonen, danach weiter mit [`guidelines/README.md`](guidelines/README.md).

```powershell
git clone https://github.com/bittlinkm/playbook.git $HOME\.playbook
```

Nach Änderungen prüfen:

```powershell
node --test $HOME\.playbook\tests\content.test.js
```
