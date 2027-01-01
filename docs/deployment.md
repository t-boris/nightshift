# Running NightShift locally and preparing production

[Implementation plan](backlog.md) · [Design gallery](gallery.html) · [Executor transport](executor-protocol.md) · [Протокол на русском](executor-protocol.ru.md)

**Current state.** The repository runs the [local MVP](local-mvp.md) and the same service on Vercel with Neon at [nightshiftdev.app](https://nightshiftdev.app) (the `PUBLIC_URL` of production; the service refuses every other host, the old `nightshift-wheat-theta.vercel.app` included). The design gallery is local only.

## Releasing to Vercel

The whole service is one function (`api/server.js`, 300 s, iad1). `.vercelignore` is an allowlist. The function never migrates: it stays unready until the database has its revision, and it accepts later revisions so a rolled back release keeps working.

GitHub repository access uses a GitHub App separate from the GitHub sign-in provider. Register the App with `https://nightshiftdev.app/api/account/github/callback` as an authorization callback, expiring user access tokens, and read access to repository metadata and contents. Set `NIGHTSHIFT_GITHUB_APP_ID` to its OAuth client ID, `NIGHTSHIFT_GITHUB_APP_SECRET` to its client secret, and `NIGHTSHIFT_GITHUB_APP_SLUG` to its slug. Provide a random base64-encoded 32-byte `NIGHTSHIFT_GITHUB_TOKEN_KEY` through the deployment's secret store. Preserve this key across deployments so existing connections remain readable.

```sh
# 1. Preview: its own Neon branch `preview` and a Preview-only DATABASE_URL, synthetic data only.
MIGRATION_DATABASE_URL="$(neonctl connection-string preview --project-id <id> --role-name neondb_owner --database-name neondb)" \
  node scripts/migrate.mjs nightshift_runtime
vercel deploy --target=preview --env NIGHTSHIFT_REVISION="$(git rev-parse --short HEAD)" --env NIGHTSHIFT_COMMIT="$(git rev-parse HEAD)"
vercel curl /api/health --deployment <url>

# 2. Production: migrate with the owner role, deploy, compare the served revision.
MIGRATION_DATABASE_URL="$(neonctl connection-string main --project-id <id> --role-name neondb_owner --database-name neondb)" \
  node scripts/migrate.mjs nightshift_runtime
vercel deploy --prod --env NIGHTSHIFT_REVISION="$(git rev-parse --short HEAD)" --env NIGHTSHIFT_COMMIT="$(git rev-parse HEAD)"
curl https://<domain>/api/version

# Back to the previous release, and forward again.
vercel rollback <previous deployment url>
vercel promote <newer deployment url>

# The first account: a one-time secret, printed to your terminal and not to the host logs.
DATABASE_URL="$(neonctl connection-string main --project-id <id> --role-name nightshift_runtime --database-name neondb --pooled)" \
  node scripts/setup-secret.mjs
```

Migrations must only add, so that the previous release keeps serving after them.
Project-scoped standing permissions live in their own nullable column (`device.project_rules`) rather than `device.allow_rules`: during a rollback to a pre-F94 release, computer-wide rules remain visible and editable, project rules stay inactive and untouched (never applied or overwritten), and they resume automatically after upgrading again.

Agents work with full access unless a launch or the computer says otherwise. `NIGHTSHIFT_DEFAULT_PERMISSION=ask` (or `auto`)
on the service changes that default for everything nobody chose.

A connected computer holds its WebSocket in one function instance and reconnects when the instance reaches its time limit. That instance checks the database every second, so **Neon does not suspend while a computer is connected**. Watch the compute hours of the plan, or pause the computer when you do not need it.

## Local Docker Compose

From the repository root, run the following with Docker Compose available.

```sh
docker compose up -d --build --wait
docker compose ps
curl -i http://127.0.0.1:4317/api/health
```

Open [the Cockpit](http://127.0.0.1:4317) and follow [Running the local MVP](local-mvp.md). The [gallery](http://127.0.0.1:4317/gallery.html) is at `/gallery.html`. Search for F25 or NS-10H, open a preview and inspect the normal, blocked and completed examples. The gallery also opens [directly from disk](gallery.html). File mode skips the database check. Use `NIGHTSHIFT_PORT=4318 docker compose up -d --build --wait` to change the local port.

| Component | Local foundation | Production target |
| --- | --- | --- |
| Website | Node.js 22, the Cockpit and the design gallery on loopback | Vercel in iad1, public assets only. The gallery stays local |
| API | `server/` checks the schema revision, then delegates readiness to `api/health.js` | Vercel Functions with the same readiness handler |
| Database | PostgreSQL 18, named volume, internal Compose network | Neon PostgreSQL 18 in AWS us-east-1, production-only pooled runtime connection |
| Future dispatch | Shared SQL outbox and outbound WSS, optional worker for scheduled wake-ups | Bounded functions, durable PostgreSQL state, scheduled recovery and resumable WSS |
| Native tools | Separately enrolled desktop or headless app | Same runtime on the user's authorized computers |

```mermaid
flowchart TB
  subgraph Local["Local installation"]
    B["Browser on host"] -->|127.0.0.1:4317| W["web · Node"]
    W -->|Internal network| P[("db · Postgres 18")]
    P --> V["Named volume"]
  end
  subgraph Shared["Shared installation"]
    C["Phone or browser"] -->|HTTPS| S["Vercel · iad1"]
    S -->|TLS pool| N[("Neon · us-east-1")]
  end
  E["Future paired native app"] -.->|Choose one site| S
  E -.->|Or local installation| W
  E --> A["Installed agents, Git and CI adapters"]
```

The local password in Compose is for an isolated, disposable development database. The database has no published host port. No cloud credential, Docker socket, user home, provider login or working repository is mounted in the web container. Do not expose this development stack publicly. Intended self-hosting needs an authenticated application, TLS, least-privilege roles, backup and recovery controls. The first build needs access to container and dependency registries.

`docker compose down` stops the containers and retains the named volume. Run the start command again to resume. A stopped database returns HTTP 503 with `ready:false`. A working query returns HTTP 200 with `ready:true`. Locally the service also requires the schema revision of its build. It applies the migrations in `db/migrations/` at startup.

## Updating the local installation

```sh
node scripts/release.mjs verify            # build the committed HEAD beside the installation and check what it serves
node scripts/release.mjs promote           # verify, then replace the installation; keeps the image that served before
node scripts/release.mjs rollback          # return to that image; records stay, also after a new migration
```

`--check "<command>"` adds a check of the feature itself against the candidate at `NIGHTSHIFT_URL`. A candidate that serves another revision than asked, misses a file of the page or fails the check is not promoted.

## Backup and restore

```sh
node scripts/backup.mjs save ~/nightshift.dump       # DATABASE_URL set: that database instead of the Compose one
node scripts/backup.mjs restore ~/nightshift.dump    # only into an empty database
```

The file holds password hashes and private records, so keep it private. A restore signs everyone out, marks unfinished attempts interrupted and pauses every computer: check each branch, then resume. Nothing is run again by itself. After restoring a Neon branch by other means, run `DATABASE_URL=… node scripts/backup.mjs reconcile` before the service takes work. Git holds code, checkpoints and published decisions; restoring Git alone does not bring back tasks, history or usage.

## Provisioned resources

- [Vercel project nightshift](https://vercel.com/tboris-7928s-projects/nightshift) in the existing team. The local checkout is linked through ignored CLI metadata. Automatic Git deployment and a public launch are outside this setup.
- [Neon project nightshift](https://console.neon.tech/app/projects/rough-glitter-04817468) on the Free plan via the Vercel-managed organization. Branch `main`, database `neondb`. The role `nightshift_runtime` can connect and perform the readiness query. It lacks database and public-schema creation privileges. No owner credential was added to Vercel.
- Production `DATABASE_URL` is a [sensitive Vercel environment variable](https://vercel.com/docs/environment-variables/sensitive-environment-variables) using a [pooled Neon connection](https://neon.com/docs/connect/connection-pooling). Local and preview deployments do not inherit this connection. The Vercel integration provisions the resource. Only the restricted runtime connection was configured manually.

## Before promoting an application release

1. Create a separate preview branch or database with synthetic fixtures. Check the target identity and restrict application privileges to the necessary objects. Keep schema migrations in a separate controlled job using its own connection. Serialize changes, verify the migration ledger and preserve backward compatibility during rollback.
2. Validate the artifact allowlist in `.vercelignore`, public output directory, API routing and selected [Vercel region](https://vercel.com/docs/functions/configuring-functions/region). Exclude mock documents, design artifacts, development state and credentials. Verify an unconfigured preview fails closed. Configure [WebSocket reconnects](https://vercel.com/docs/functions/websockets) before allowing enrolled hosts.
3. Run contracts for auth, isolation, idempotent commands, renewable grants, replay, usage and redaction on both installations. Demonstrate scheduled work after a cold start, including an all-executors-off interval. A web request cannot be the sole owner of outstanding work.
4. Exercise outage recovery and F78. Compare build identity, permissions, role checks, cost receipts and deletion evidence. Verify a restore in isolation. On mismatch stop new claims, inspect outstanding writes, restore a compatible application release and reconcile before resuming dispatch.
5. Decide media storage, purge guarantees, real-time call infrastructure, scheduled job cadence, database connection budget, recovery objectives and monitoring thresholds using workload tests. These services have not been provisioned. Record real hosting and AI expenses separately. Free registration does not imply zero operating cost.

The installation is independent from the applications its users build. Each project chooses its own delivery destination, approvals, recovery and any customer agreement.
