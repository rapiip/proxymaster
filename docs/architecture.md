# Implementation plan and decisions

The inspected workspace was empty, without a framework or Git history. Target one trusted administrator and one worker per installation. Keep the database private.

1. Define trust boundaries, schema and operational risks here. Verify the development toolchain.
2. Build a Next App Router shell, session boundary, validated JSON API, PostgreSQL migration and worker infrastructure. Check compilation and migration replay.
3. Implement inventory, groups, preview/import, real tunnel measurements, IP adapters and explicit exports. Exercise parsing, privacy and transport failures.
4. Add scheduled checks, history, selection, activity, settings and operator backups. Exercise concurrent selection, recovery and cancellation.
5. Review authentication, DNS pinning, encryption, query plans, limits and stale work.
6. Run tests, production build, browser and deployment checks. Record evidence, gaps and operating procedures.

## Structure and data flow

- app contains the browser shell and same-origin route handler. ui holds interactive views. Only explicitly public fields cross the API.
- lib contains schemas, SQL services, cryptography, formats, selection and network probes. scripts runs migrations, provisioning and workers. tests covers units, real database and browser workflows.
- migrations owns users, expiring sessions, groups, proxies (tags as a searchable array), measurements including IP snapshots, settings, profiles with locked selection state, events and durable jobs.
- PostgreSQL transactions, partial unique indexes and SKIP LOCKED replace Redis/BullMQ and ORM coordination. This keeps enqueue and state changes atomic on a small VPS. Use pg with bound parameters and versioned SQL. One worker controls global parallelism. Fence stale leases and configuration revisions.
- Use verified HTTPS through a pinned proxy, bounded time and body, fixed operator-approved targets and no redirects. Remote DNS remains under the owned proxy operator's control. Restrict egress on both machines. Treat imported text and provider responses as untrusted. Encrypt secrets including pending imports. Back up the key separately.
- Selection never forwards traffic. Export is the only explicit plaintext secret release. An authenticated configuration snapshot can be restored in a transaction after reauthentication. Full SQL recovery stays outside the HTTP process.

## Guidance applied

Downloaded with Codex skill-installer from the upstream repositories listed by [Vercel React](https://www.skills.sh/vercel-labs/agent-skills/vercel-react-best-practices), [Supabase Postgres](https://www.skills.sh/supabase/agent-skills/supabase-postgres-best-practices) and [Anthropic frontend design](https://www.skills.sh/anthropics/skills/frontend-design). Apply parallel independent reads, lazy chart loading, bounded lists, pooled connections, indexed queue claims and a responsive instrument panel with legible empty states. These local authoring guides are not runtime dependencies.

## Delivered structure

```text
app/
  api/[action]/route.ts    request limits, authentication, error boundary
  page.tsx layout.tsx     shell, navigation, session and theme
  icon.svg style.css      identity, accessible controls and responsive layout
ui/
  common.tsx locale.ts    shared controls, data hooks and translated labels
  dashboard.tsx chart.tsx
  inventory.tsx transfer.tsx operations.tsx settings.tsx backup.tsx password.tsx
lib/
  db.ts schema.ts         pooled transactions, encryption, validation
  service.ts read.ts      mutations, pagination and dashboard queries
  inventory.ts backup.ts  parsing, duplicate detection, serialization, recovery
  network.ts transport.ts providers.ts
  queue.ts monitor.ts rotation.ts
migrations/
  001.sql                 tables, constraints, indexes and public inventory view
  002.sql                 lookup, expiry and relation indexes
  003.sql                 hourly aggregates, backfill and insert trigger
scripts/
  setup.mjs admin.ts worker.ts backup.mjs windows.ps1
tests/
  core.test.ts transport.test.ts fixture.ts integration.ts
  e2e.ts live.ts compose-smoke.mjs
docs/
  architecture.md install.md usage.md api.md security.md testing.md
proxy.ts                  per-request CSP nonce
Dockerfile compose.yaml .dockerignore .env.example
package.json package-lock.json tsconfig.json next-env.d.ts AGENTS.md
next.config.mjs eslint.config.mjs .gitignore README.md
```

The app uses strict TypeScript, Next App Router, React Hook Form for login, Zod at the service boundary, TanStack Table, Lucide, local Inter fonts and lazy Recharts. A small CSS token system, native dialogs and shared controls keep the interface editable in this repository. The transport uses Node sockets, the socks package, a bounded SOCKS4A exchange and explicit TLS verification. This exposes TCP, target TLS and first-byte timing separately.

## Operational invariants

The database owns scheduled work. A partial unique index admits one live check per proxy. A worker claims due rows with a fresh lease ID and renews every two seconds. After a crash the lease expires in one minute. A stale worker cannot commit its result. A revision check rejects measurements made against edited credentials. Network failures retry with bounded exponential delay. Job execution faults have a separate retry budget. Cancellation invalidates the lease and stops in-flight work on the next renewal. Imports commit chunks of 150 with their progress marker, so cancellation preserves completed chunks.

Each committed measurement updates an hourly row in the same transaction. Statement-level PostgreSQL triggers maintain per-proxy, per-connection-generation totals from changes to hourly rows, including retention deletions. The inventory view reads those totals through its indexed join, while time-window analysis still uses hourly data. Raw tests retain IP changes, provider observations, timing and errors. The raw retention policy defaults to 30 days. Hourly summaries have a separate retention policy and are kept indefinitely by default. The worker removes older rows in bounded batches and follows up more frequently while a full batch remains. Dashboard aggregates weight individual samples. Connection changes start a new measurement generation and preserve previous results in the history. Archiving preserves a proxy and its measurements, while permanent deletion cascades to related history and summaries.

Tags are a PostgreSQL text array. The primary group is a foreign key. A profile locks its own cursor and stores a sticky member reference. Jobs and events retain bounded public summaries. The application supports one worker per installation. The database coordinates claims across processes, but the concurrency setting applies to each process.
