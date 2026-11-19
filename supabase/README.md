# Database

Core tables: `documents` (pgvector, 3072-dim `gemini-embedding-001`), `chat_sessions`,
`usage_logs`, `bookmarks`, `message_feedback`, `user_niks`.

| Folder | Contents | Run it? |
| --- | --- | --- |
| `migrations/` | Dated schema changes — the source of truth | Apply pending migrations in dependency order |
| `sql/` | Older changes applied by hand before migrations existed | Already applied in production |
| `snapshots/` | Dump of production RPC functions | Only to restore missing functions |
| `tests/` | Read-only SQL checks and local PGlite tests | Run PGlite locally |

## Restoring a database

Restore the base schema and data from a database backup, including function permissions. Check the restored migration history before applying pending changes. For manual figures, create the table first, apply the legend migration before the later RPC revisions, then load the figures before applying keyword updates.

The August snapshot is a historical recovery reference. Running it in full after a restore overwrites newer retrieval functions and permissions. For a missing function, use its latest migration and the applicable grants. The vector and hybrid searches are defined in `migrations/20261119c_vector_768_prefilter.sql`. For a function available only in the snapshot, recover its individual definition and check later access changes, including `migrations/20261001_security_hardening.sql`.

## Rules

- Every schema change is one new file in `migrations/`, named `YYYYMMDD_description.sql`,
  written to be safe to re-run (`if not exists`, `create or replace`).
- If the backend writes a new column, run the migration **before** deploying the backend:
  PostgREST rejects unknown columns.
