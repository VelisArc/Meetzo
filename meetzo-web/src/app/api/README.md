# `src/app/api/**` does not run in production

`meetzo.online` is a **static export** on Cloudflare Pages (`npm run build:static`,
`output: "export"` in `next.config`). A static export has no Node server, so Next
never mounts these route handlers: a request to `https://meetzo.online/api/...`
answers **404 from Pages**, and this entire directory — plus the helpers it
imports from `src/lib/server/` (`telegramEngine.ts`, `telegramAccount.ts`,
`otpStore.ts`, `rateLimit.ts`, `requireUser.ts`, `verifyToken.ts`, `cors.ts`) —
is not the code any client talks to.

What actually serves the platform:

| Traffic | Served by |
| --- | --- |
| every `/api/**` call from web and mobile | `https://api.meetzo.online` — `meetzo-server/` (Hono), reached through `getApiUrl()` from `@/lib/api` |
| `wss://api.meetzo.online/chat` | the same Hono process (`meetzo-server/src/server/chat.ts`) |
| Telegram bot updates | the API host (`meetzo-server/src/server/telegram.ts`); `src/app/api/telegram/webhook/route.ts` here cannot verify a webhook, because `ensureIdToken` needs a user cookie that a server-to-server call never carries |

Why the files are still here: they are the previous implementation of the API and
were the reference while the Hono server was written, and `npm run typecheck`
keeps them compiling. Nothing in `src/app/[locale]/**` imports them, and no
client fetches them relatively — `git grep 'fetch("/api/'` returns nothing.

Two consequences worth knowing:

1. Editing a handler here changes **nothing** in production. Change the
   equivalent route in `meetzo-server/src/server/` instead.
2. They must never become load-bearing again. Anything that uses `headers()`,
   `cookies()`, `process.env` secrets or a route handler breaks the export — and
   a broken export is the failure mode that took `meetzo.online` weeks behind,
   because Pages keeps serving the last good build. CI builds the export and
   counts the pages for exactly that reason (`.github/workflows/web-ci.yml`).
