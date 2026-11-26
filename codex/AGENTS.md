# Playbook

Bei Entwicklungsarbeit zuerst `~/.playbook/AGENTS.md` lesen
(Windows: `%USERPROFILE%\.playbook\AGENTS.md`) und danach arbeiten.
Von dort nur die Datei lesen, die zum aktuellen Schritt gehört.
Ist die Datei nicht lesbar: melden und vor Änderungen fragen.

`~/.playbook/guidelines/` nicht lesen, auch wenn das Playbook darauf verweist.
Stattdessen gilt die Kurzregel im jeweiligen Schritt.

Die Skills des Playbooks liegen unter `~/.playbook/skills/<name>/SKILL.md`
und sind als `ext-<name>` verknüpft.

Immer, auch ohne Playbook:
- Antworten auf Deutsch, Code und Commits auf Englisch.
- Erst kurzer Plan, dann auf Go warten. Test vor Code.
- Nie ohne Go: löschen, Force-Push, mergen, deployen, Major-Updates.
- Nie Secrets in Dateien schreiben.
