# Codex-Anschluss

Codex liest `~/.codex/AGENTS.md` bei jedem Start. Die Vorlage liegt hier in `AGENTS.md`, einmal je Rechner und nach jeder Änderung kopieren:

```powershell
Copy-Item $HOME\.playbook\codex\AGENTS.md $HOME\.codex\AGENTS.md
```

Codex liest `guidelines/` nicht: Die Freigabe der Firma gilt für Claude, Codex würde die Texte an OpenAI senden.

## Skills

Codex sucht Skills in `~/.agents/skills`. Dort legt auch der Skill-Installer seine Ordner ab, deshalb heißen die Verknüpfungen `ext-<name>`, wie bei Claude Code.

Windows, als Junction:

```powershell
Get-ChildItem $HOME\.playbook\skills -Directory | ForEach-Object { $l = "$HOME\.agents\skills\ext-$($_.Name)"; if (-not (Test-Path $l)) { New-Item -ItemType Junction -Path $l -Target $_.FullName } }
```

Linux:

```bash
mkdir -p "$HOME/.agents/skills"; for d in "$HOME"/.playbook/skills/*/; do n=$(basename "$d"); [ -e "$HOME/.agents/skills/ext-$n" ] || ln -s "${d%/}" "$HOME/.agents/skills/ext-$n"; done
```

## Grenzen

Die Hooks aus `claude/` laufen in Codex noch nicht. Codex kennt bei Hooks kein „ask“, nur „deny“, und ändert Dateien mit `apply_patch`. Bis das angepasst ist, schützen in Codex nur seine eigene Freigabe-Abfrage und `AGENTS.md`: keine Testsperre, kein Secret-Schutz.
