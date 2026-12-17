# ThaiOML Backend

This is the FastAPI backend for ThaiOML. It handles RAG (Retrieval-Augmented Generation) and SNOMED CT terminology lookups.

---

## 1. Local Development Setup

1. **Install dependencies via `uv`:**
   ```bash
   uv sync
   ```

2. **Configure Database (Local or Supabase):**
   Ensure PostgreSQL has the `vector` and `pg_trgm` extensions enabled.
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   ```
   Set `DATABASE_URL` in your `.env`:
   ```bash
   # Supabase Session Pooler format (IPv4 compatible):
   DATABASE_URL=postgresql+psycopg://postgres.[ref]:[PASSWORD]@aws-0-[region].pooler.supabase.com:6543/postgres?sslmode=require
   ```

3. **SNOMED CT Lookup Feature (Optional):**
   - Use the complete International RF2 **Snapshot** release, not Full or Delta files. Place exactly one `sct2_Concept_Snapshot_INT_<YYYYMMDD>.txt` and the matching `sct2_Description_Snapshot-en_INT_<YYYYMMDD>.txt` directly in `backend/data/`. Move the previous release files elsewhere.
   - The Supabase schema must already be initialized and migrated. The importer preserves the existing tables, indexes, grants, and RLS policies; it does not create a schema. `DATABASE_URL` must identify the intended database and a trusted role with permission to read, truncate, and load both SNOMED tables. A direct connection or session pooler is suitable.
   - From `backend/`, optionally validate without connecting to the database: `uv run ingest --validate-only`.
   - Run `uv run ingest`. It validates both files into a temporary local SQLite database, then replaces both tables in one PostgreSQL transaction using COPY. Updated terms and new IDs replace the previous release; inactive or absent records are removed. Active descriptions belonging to inactive concepts are excluded. There is no separate Supabase upload step.
   - Imports block SNOMED table access while uploading. Schedule a maintenance window and allow temporary server disk headroom for the old and replacement data plus WAL; the old files remain until commit to support rollback. Local staging also needs disk space for both parsed snapshots.
   - The importer verifies row counts and checks the projected total size of all PostgreSQL databases against **460,000,000 bytes** before committing. Failed validation, loading, or the size check leaves the previous release intact. It reports the measured total after commit; unrelated concurrent database growth can still exceed the limit. A larger release that cannot fit is rejected rather than partially imported.

   To use another directory: `uv run ingest --data-dir /path/to/snapshot-files`.

   Ingestion tests run with `uv run pytest -q tests/test_ingest_snomed.py`. Set `SNOMED_TEST_DATABASE_URL` to a disposable PostgreSQL database named `snomed_ingestion_test` to include database integration tests; those tests replace its SNOMED tables. They never use `DATABASE_URL`.

4. **Start the server:**
   ```bash
   uv run backend
   # or
   uv run uvicorn backend.main:app --reload --port 8080
   ```

---

### Article AI input

Ask the Library remains paused. Its Markdown ingestion script (`python -m backend.scripts.ingest`, distinct from the SNOMED `ingest` command) and the active Auto Link service share a text-only filter. It excludes managed image markup, alt text, captions and media paths before embedding or model calls, including all third-party noncommercial figures. Ordinary teaching text and citation links remain; neither pipeline fetches image bytes. Unsupported image syntax fails closed. Retrieval accepts only chunks marked with the current text policy; reindex and reconcile a verified publication snapshot before reactivating RAG. Do not run indexing against production without explicit approval.

---

## 2. Production Deployment (Google Cloud Run)

The backend is containerized via a multi-stage Dockerfile utilizing Astral's official `uv` image.

### Build and Test Container Locally
```bash
docker build -t thaioml-backend .
docker run -p 8080:8080 --env-file ../.env thaioml-backend
```

### Database migrations

The backend deployment reads `SUPABASE_DATABASE_URL` from Secret Manager, applies Alembic migrations, and verifies the revision and required SNOMED indexes before deploying Cloud Run. Deployments run one at a time. Alembic uses the Supabase session pooler when the runtime URL points to the shared transaction pooler.

For an existing database without Alembic history, verify its schema and access controls against the matching revision before stamping that revision. Then run `alembic upgrade head`. The deploy check rejects missing or invalid indexes even if the recorded revision is current. If an interrupted concurrent build leaves an invalid index, inspect it before dropping it concurrently and retrying. If its migration is already recorded, restore the index using the migration's definition and rerun the check.

### Deploy to Google Cloud Run
Deploy directly from source with the Google Cloud CLI:
```bash
gcloud run deploy thaioml-backend \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --port 8080 \
  --set-env-vars "CLERK_JWT_ISSUER=https://<your-clerk-domain>,CLERK_JWT_AUDIENCE=<template-audience>" \
  --set-secrets "DATABASE_URL=THAI_DB_URL:latest,OPENROUTER_API_KEY_RAG=OPENROUTER_API_KEY:latest,HUGGINGFACE_API_KEY_EMBEDDING=HF_API_KEY:latest"
```

Set the GitHub Actions repository variable `BACKEND_URL` to the Cloud Run service URL. The frontend deployment passes it to the Worker. For local development, set `BACKEND_URL=http://127.0.0.1:8080` in `webapp/.env.local` or your shell.
