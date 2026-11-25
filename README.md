# Playbook

Agentenneutrale Arbeitsweise für die Entwicklung: Prozess, Gates und Themenregeln. Jeder Agent bekommt nur einen Verweis auf dieses Repo und liest die Datei, die zum Thema passt.

| Pfad | Inhalt |
|---|---|
| `AGENTS.md`, `process/`, `topics/` | Regeln, im Aufbau |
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
