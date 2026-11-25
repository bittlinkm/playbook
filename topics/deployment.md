# Deployment

Standard: Cloudflare Workers Builds, ein Worker je Branch.

| Branch | Worker |
|---|---|
| `dev` | `<projekt>-dev` |
| `main` | `<projekt>`, live |

- Deployment läuft automatisch beim Push auf den Branch. Ein Merge nach `main` geht live, also nur mit Go.
- Kein `wrangler deploy` und kein `npm run deploy` von Hand ohne Go.
- Setup, Stolperfallen und Deploy-Status: Skill `cloudflare-workers-deploy`, falls vorhanden.

## CMS

- Ein CMS darf direkt auf `main` committen.
- Danach `main` → `dev` syncen. Fast-Forward-Push auf `dev` ist dafür erlaubt, bei Konflikten ein Sync-PR über einen eigenen Branch.
- Weitere erlaubte Direkt-Pushes: `topics/git.md`, Abschnitt Ausnahmen.
