# Green-Compute

Carbon-aware AI middleware. A user submits a prompt; Gemini triages it as urgent or deferrable; a scheduler runs
it now or waits until the grid is greener (the lowest 30% of the 48h forecast, "P30") or a greener region is
available; the finished task gets a signed PDF certificate whose QR code opens a public verification page.
`README.md` covers setup, deployment and the emissions method; `PROJECT_GUIDE.md` is the long-form write-up for
presentations.

## Run locally (Windows)

Backend (FastAPI, port 8000), from `backend/`:

```powershell
.\venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

Frontend (React + Vite, port 3006), from `frontend/`:

```powershell
npm run dev -- --port 3006
```

- First-time setup: `python -m venv venv; .\venv\Scripts\python.exe -m pip install -r requirements.txt` in
  `backend/`, and `npm install` in `frontend/`.
- Before calling frontend work done, run `npm run build` (runs `tsc -b`) and `npx eslint src`; both must pass.
  `npm run dev` does not type-check.
- There is no automated test suite. `backend/tests/benchmark.py` is a load script against a running backend.
  Check backend changes by calling the API (`/tasks`, `/certificate/{id}`, `/verify/{id}?sig=`) and reading the
  generated PDF.
- uvicorn runs without `--reload`: restart the backend after editing Python files.

## Configuration

Settings live in `backend/app/core/config.py`, read from `backend/.env` (git-ignored; template in
`backend/.env.example`). Never read, print or commit `backend/.env`: it holds the user's Gemini key.

- `GOOGLE_API_KEY` empty → `get_llm()` silently returns `MockLLM`.
- `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`; Gemini 1.5/2.5 models reject new accounts.
- `SECRET_KEY` signs certificates. Changing it invalidates every issued certificate.
- `ENVIRONMENT=production` makes startup fail on a weak `SECRET_KEY`, missing Gemini key or localhost
  `FRONTEND_URL` (`check_production_settings`).
- `FRONTEND_URL` is used in certificate QR codes and verify links. Frontend reads `VITE_API_URL` at build time.
- `DATABASE_URL`: SQLite by default; `postgres://` URLs are rewritten to `postgresql+psycopg://`.

Deployment: `render.yaml` (Render Blueprint: Postgres + API + static site with an SPA rewrite for `/verify/*`).

## Architecture

- `backend/app/main.py`: routes (`/carbon`, `/forecast`, `/grid-mix`, `/stats`, `/estimate` (prompt token count), `/tasks`, `/verify/{id}`,
  `/certificate/{id}`, `/health`), the per-IP rate limit, `to_response()`, and the worker loop started on startup.
- `backend/app/agents/`: LangGraph decision graph, triage → scheduler → END. It decides; it does not run the task.
- `backend/app/services/task_runner.py`: `execute_task()` runs the prompt on Gemini and stores tokens, intensities,
  emissions and the signature. Used right after scheduling and by `resume_ready_tasks()` for paused tasks.
- `backend/app/core/`: `carbon_service.py` (UK provider: live forecast; IN is `SimulatedRegionalProvider`),
  `live_providers.py` (DE from Energy-Charts, US from CAISO: live, no forecast, so P30 comes from measured history;
  they fall back to their simulated model, with `simulated` true, when the feed is down), `emissions.py` (the savings
  formula), `llm.py`, `config.py`, `registry.py`.
- Energy-Charts allows ~2 requests a minute per IP: keep the provider cache (`cache_minutes`) when changing it.
- A task's `execution_data` ("live"/"simulated") is recorded when it runs and is signed only when set, so older
  certificates still verify.
- `backend/app/utils/`: `reporting.py` (PDF via fpdf2) and `security.py` (HMAC over `certificate_payload()`).
- `backend/app/db/`: SQLModel tables and `init_db()`.
- `frontend/src/api.ts`: axios client, all response types, and `formatCO2` / `parseUtc` helpers.
  Routes: `/` (tabbed `App.tsx`: Dashboard, Compute, Reports) and `/verify/:id`.

## Rules and gotchas

- Keep the app honest: never show hardcoded or invented figures. Anything from a simulated region must be labelled
  as simulated, and new emissions figures must come from `emissions.calculate()`.
- If you add a field to the certificate, add it to `certificate_payload()` too, or it can be edited without
  breaking verification.
- Read Gemini replies with `response.text`, never `response.content`: newer models return a list of parts.
- DB datetimes are naive UTC (`datetime.utcnow()`) on `NaiveDatetime` fields; SQLModel 0.0.50 rejects plain
  `datetime` values without a timezone. The frontend must parse them with `parseUtc()`.
- There is no migration tool. `init_db()` creates tables and adds missing columns (additive only). Renaming or
  retyping a column needs a manual migration.
- Tasks with `tokens_used IS NULL` were completed before measurements existed: they are excluded from `/stats`
  and get no certificate.
- fpdf core fonts are Latin-1 only: pass any model-generated text through `_safe()` in `reporting.py`.
- Many frontend source files use CRLF line endings. Edit tools that match multi-line text must account for that.
- Backend dependencies are pinned in `requirements.txt` on purpose. Upgrade one at a time and retest.
