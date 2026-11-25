# 4 Tests zuerst (Gate 3)

Ziel: die Story als rote Tests, vom Menschen geprüft.

## Quelle

`guidelines/agent-skills/playbook/04-tests-zuerst.md`

## Kurzregel

- Je Kriterium mindestens ein Test, dazu Grenzfälle. Ein Test prüft ein Verhalten.
- Tests ausführen und zeigen, dass sie aus dem richtigen Grund scheitern.
- UI: Playwright vor der Umsetzung, Selektoren über Rolle, Label oder `data-testid`, keine festen Wartezeiten.
- Rote Tests committen, dann auf das Review warten.

## Eigene Abweichungen

- Der Mensch reviewt allein, kein Team.
- Playwright gilt für Angular und Astro. Hat ein Projekt noch keins, das Einrichten vorschlagen und auf Go warten.
- Signaturen ohne Logik sind erlaubt, damit typisierte Tests kompilieren.
- Hat ein Projekt kein Test-Setup, zuerst eins einrichten, nach dem Standard des Frameworks.

## Hilfen

Falls vorhanden: `superpowers:test-driven-development`, `playwright-cli`.

## Weiter, wenn

- [ ] jedes Kriterium abgedeckt ist
- [ ] die Tests committed sind und scheitern
- [ ] der Mensch die Tests freigegeben hat

Ab hier sind diese Tests gesperrt.
