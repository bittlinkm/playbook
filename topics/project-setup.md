# Projekt-Setup

## AGENTS.md

- Jedes Projekt braucht eine `AGENTS.md` im Root für Projektwissen: Stack, Befehle, Konventionen, Stolperfallen, Entscheidungen.
- Fehlt sie: Vorschlag zeigen, nach Go committen.
- Neues Projektwissen dort festhalten, nicht im Playbook und nicht in globalen Dateien.
- Im Projekt nur `AGENTS.md`, keine `CLAUDE.md` und keine `CLAUDE.local.md`. Claude Code würde sonst die `AGENTS.md` nicht laden. `CLAUDE.md` ist nur für das globale Setup in `~/.claude`.

## Projekt mit CLAUDE.md statt AGENTS.md

Beim ersten Arbeiten im Projekt ansprechen. Umzug auf eigenem Branch `chore/agents-md` mit PR: `git mv CLAUDE.md AGENTS.md`, oder den Inhalt in eine vorhandene `AGENTS.md` übernehmen.

## Neues Repo

- Immer `main` und `dev` anlegen, `dev` als Default-Branch.
- Test-Setup vor dem ersten Code, siehe `process/04-tests.md`.
