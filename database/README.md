# Database

PostgreSQL 18 on Google Cloud SQL (`dash5-db`, database `dash5`). The app reaches it only through the
backend (`cloudrun/server/google/`), which runs PostgREST in front of it. Row-level security decides what
each account can read.

| Path | Contents |
| --- | --- |
| `skema.sql` | The current structure: tables, functions, policies, grants. Generated, never edited by hand. The `mc_*` policies and grants used by the Mission Control upload page are left out |
| `awal.sql` | Extensions and roles that must exist before `skema.sql` |
| `jadwal.sql` | Scheduled jobs (pg_cron), run after `skema.sql` |
| `migrations/` | Changes applied since 29 December 2026 |
| `tests/` | `*.pglite.mjs` run locally without a server, `*.sql` run against the live database |
| `sambung.sh` | Opens a connection to the live database and runs a command with it |
| `skema.sh` | Regenerates `skema.sql` from the live database |

## Changing the database

1. Write one new file in `migrations/`, named `YYYYMMDD_description.sql`, safe to run twice.
2. New tables and functions in `public` are private by default: enable row-level security and add the grants they need.
3. Try it locally, then apply it before deploying the backend that depends on it:

```bash
bash database/sambung.sh psql --single-transaction -v ON_ERROR_STOP=1 -f database/migrations/FILE.sql
bash database/sambung.sh bash database/skema.sh
```

Changing `match_documents_keyword_ranked` or `match_manual_figures` also needs the same change in
`cloudrun/server/korpus/`. New columns the backend reads from `documents` or `manual_figures` must be added
to `segarkan_korpus` as well.

`sambung.sh` needs `gcloud` (signed in), `cloud-sql-proxy` and the PostgreSQL 18 client tools on the PATH.

## Tests

```bash
npm install --no-save @electric-sql/pglite
node database/tests/skema.pglite.mjs
node database/tests/login_gmail.pglite.mjs

bash database/sambung.sh psql -f database/tests/audience_scope.sql
bash database/sambung.sh psql -f database/tests/model_isolation.sql
bash database/sambung.sh psql -f database/tests/retrieval_harness.sql
bash database/sambung.sh psql -f database/tests/kecepatan.sql
```

## Restoring

Cloud SQL keeps daily backups for 7 days; restoring one is the normal route. For an empty server, run
`awal.sql`, `skema.sql`, load the data, then run `jadwal.sql`.
