# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

hrmgo is a single-user Go service for one HRM Extreme Vietnam account. It keeps the HRM session alive by pinging it on an interval, does check-in/check-out, shows attendance and leave, and logs time to Redmine. You use it through an embedded React web UI, a Telegram bot, or an optional remote-control page on Vercel (`web-remote/`). Despite the `Rust` in the parent path, the project is Go + TypeScript.

Code comments, log messages, UI text and docs are in Vietnamese. Keep new ones in Vietnamese.

## Commands

Build (PowerShell, repo root):

```
.\build.ps1                 # build web UI into internal/webui/dist, then hrmgo.exe
.\build.ps1 -Check          # go vet, go test, tsc -b, oxlint first; stops on failure
.\build.ps1 -Run            # build, stop any hrmgo.exe running from this folder, then run it
.\build.ps1 -SkipWeb        # reuse the existing internal/webui/dist
.\build.ps1 -Target linux   # dist\linux-amd64 (binary + hrmgo.service + install.sh converted to LF)
```

Go binaries build with `CGO_ENABLED=0 -trimpath -tags timetzdata`. Keep CGO off: the SQLite driver is `modernc.org/sqlite` (pure Go), and cross-compiling to Linux relies on that.

Go:

```
go test ./...
go test ./internal/app -run TestName -v      # single test
go vet ./...
```

`go build` works without building the UI first (`internal/webui/dist/.gitkeep` keeps the `//go:embed all:dist` valid), but the served UI will then be empty.

Web UI (`web/`: Vite, React 19, TypeScript 7, oxlint):

```
npm run dev      # :5173, proxies /api to the Go backend on 127.0.0.1:8080
npm run build    # tsc -b + vite build -> ../internal/webui/dist (emptied first)
npm run lint
npx tsc -b
```

Dev loop: run the backend on :8080 (`go run ./cmd/hrmgo` or `hrmgo.exe`) and `npm run dev` in `web/`.

Remote page (`web-remote/`: Next.js 16.5, vitest, Node 22):

```
npm test                                         # vitest run
npx vitest run test/routes.test.ts -t "name"     # single test
npm run typecheck
npm run dev                                      # needs .env.local copied from .env.example
```

Run: `hrmgo [-addr 127.0.0.1:8080] [-data ./data]`. These flags are the only startup config. Everything else (HRM cookie, bot token, chat ID, ping interval, work start time, Redmine key, remote settings, web password) is stored in the DB and set through the web UI (setup wizard on first run). The root `.env` describes an older CLI/multi-user bot mode (`HRM_COOKIE`, `users.json`, `HRMGO_KEY`); `internal/config` reads no environment variables.

## Architecture

### Wiring (`internal/server/server.go`)

`server.Run` builds everything: it loads or creates `hrmgo.key`, opens the store, creates `app.Service`, then attaches the Telegram bot manager as the service's `Notifier`, along with the remote agent, the scheduler, the `svc.Maintain()` goroutine and the Gin HTTP server. When a setting changes, the service calls back through `OnBotChange` / `OnRemoteChange`, and the bot and remote agent reload in place without restarting the process.

### `internal/app` is the only business layer

The web API (`httpapi`), the bot (`bot`), the remote page (`remote`) and the scheduler (`scheduler`) are thin adapters. Every action, check-in/out included, goes through `app.Service` (`Act`, `Status`, schedules, Redmine, settings), so all surfaces apply the same checks: the check-in/out button must be open and the session alive. `app` must not know about HTTP or Telegram; it reports out only through the `Notifier` interface. Put new behaviour in `app` and expose it from each adapter that needs it.

Consumers depend on narrow interfaces (`scheduler.Runner`, `httpapi.Bot`, `httpapi.RemoteAgent`) so tests can fake them without a real HRM.

### External clients

- `internal/hrm`: HRM client, authenticated by the user's HRM cookie. `app/session.go` keeps the session alive with periodic pings.
- `internal/redmine`: Redmine REST client (API key). `app` caches the `Activity_Category` custom field.
- `internal/telegram`: minimal Bot API client. `internal/report` renders PNG reports with `gg` and the embedded Be Vietnam Pro fonts; the bot replies with an image plus a text caption.
- `internal/weather`, `internal/sysinfo` (per-OS files `sysinfo_linux.go` / `_windows.go` / `_other.go`): dashboard extras.

### Storage (`internal/store`)

SQLite with WAL and `SetMaxOpenConns(1)` (single writer). Tables: `settings` (key/value), `events`, `web_sessions`, `attendance`. The schema is one `CREATE TABLE IF NOT EXISTS` block with no migration system, so changing a column on an existing table needs explicit handling for existing DBs. New configuration usually becomes a `settings` key (constants at the top of `app/service.go`). Secret values (cookie, bot token, Redmine key, remote secret) are encrypted with AES-256-GCM using `hrmgo.key`, which is kept separate from the DB. Losing the key makes the stored secrets unreadable.

### Scheduler (`internal/scheduler`)

It ticks every 15s. A schedule runs only while hrmgo is up and within `ScheduleGrace` of its set time, with no catch-up after a late start. Holidays and approved leave are skipped. Each schedule is handled at most once per day, even when it fails. Real runs (success or error) send a Telegram message; skips only go to the schedule history.

### Remote control (`internal/remote` <-> `web-remote/`)

hrmgo sits behind a corporate firewall, so the agent only makes outbound calls: `POST /api/agent/sync` with `Authorization: Bearer <AGENT_SECRET>`. It polls every 20s when idle and every 2s while someone has the page open. Each call pushes a `Snapshot` and receives `Command`s (`checkin`, `checkout`, `refresh`, `schedule.save`, `schedule.delete`). `Result`s go back on the next sync, and commands older than 90s or with a duplicate id are dropped. Vercel keeps the snapshot and commands in Upstash Redis; hrmgo never talks to Redis directly.

The sync JSON contract is defined twice: in Go (`internal/remote/agent.go`, `snapshot.go`) and in TS (`web-remote/lib/`). Change both sides together, and keep older hrmgo builds working (the remote schedule tab already notes it needs a hrmgo build with schedules). Polling frequency drives Upstash free-tier usage (500K commands/month), so `idlePoll` is the cost knob.

The remote page is logged into with a one-time link from the bot's `/login` command. The code sits in the URL fragment, is stored as a SHA-256 hash, and expires after 3 minutes. Deployment details are in `web-remote/README.md` and `web-remote/HUONG-DAN-VERCEL.md`.

### HTTP API (`internal/httpapi`)

Gin. Everything under `/api` goes through `csrfGuard()`, which requires the header `X-Requested-With: hrmgo` and checks `Sec-Fetch-Site`/Origin, so frontend calls must send that header. Login is limited to 10 failures per 5 minutes per IP. `SetTrustedProxies(nil)` makes ClientIP the real peer address. Web sessions last 30 days. When `-addr` is not loopback, first-time password setup requires a setup code printed in the server log (`MÃ CÀI ĐẶT`). All non-API routes serve the embedded SPA from `internal/webui`.

## Conventions

- Never write cookies, tokens, passwords or secrets to logs or events. The bot deletes a `/cookie <value>` message as soon as it receives it.
- Tests use in-process fakes rather than real services: `internal/redmine/fakeredmine` (import only from `_test.go` files), the Telegram fake in `internal/telegram/fake_test.go`, `httptest` servers, and `web-remote/test/fakes.ts`.
- Both frontends use shadcn/ui **base-nova** on **Base UI** (`@base-ui/react`). Use the `render` prop, not `asChild`. Styling is Tailwind v4 with oklch tokens, and dark mode uses `next-themes`. Add components with `npx shadcn@latest add <name>` (written to `components/ui/`).
- `web-remote/AGENTS.md`: this Next.js version has breaking changes. Read the relevant guide in `web-remote/node_modules/next/dist/docs/` before writing Next.js code. `next dev` regenerates that file.
- `.\zip-project.ps1` packages the source, honouring `.gitignore` and always excluding real `.env` files (`-List` previews, `-Source web-remote` packs only the Vercel app).
- Linux deploy: `.\build.ps1 -Target linux`, copy `dist\linux-amd64` to the server, run `sudo ./install.sh`. The systemd service runs as user `hrmgo` with data in `/opt/hrmgo/data` (kept across updates).
