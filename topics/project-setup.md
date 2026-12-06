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
- Bei privaten Projekten das Board mit anlegen, siehe unten.

## Board

- Jedes private Programmierprojekt hat ein eigenes GitHub Project als Kanban-Board: auf User-Ebene, privat, benannt wie das Projekt, mit dem Repo verknüpft. Firmenprojekte nutzen weiter das Firmen-Board.
- Vorbild ist das Board von Service Hero:
  - Status: Backlog, Als Nächstes, In Arbeit, Review, Fertig
  - Felder: Priorität (Hoch, Mittel, Niedrig), Schätzung (Tage), Ist (Tage), Iteration
  - Views: Tabelle und eine Board-View „Kanban“, gruppiert nach Status
- Anlegen nach Go. Board, Status und Felder per `gh`, die Board-View legt der Mensch im Browser an.
- Stories und Bugs kommen als Issues auf das Board, siehe `process/01-refinement.md`.
- Privates Projekt ohne Board: beim ersten Arbeiten im Projekt ansprechen.
