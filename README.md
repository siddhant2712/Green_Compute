# 🌍 Green-Compute

### **Carbon-Aware AI Orchestration Middleware**

[![Python](https://img.shields.io/badge/Python-3.12-blue.svg)](https://www.python.org/)
[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.165-009688.svg)](https://fastapi.tiangolo.com/)
[![LangGraph](https://img.shields.io/badge/Orchestration-LangGraph-orange.svg)](https://python.langchain.com/docs/langgraph)

**Green-Compute** reduces the carbon footprint of AI workloads. Google Gemini triages each task as urgent or
deferrable; deferrable tasks run only when the electricity grid is in its greenest 30% (or in a greener region),
and every completed task gets a signed PDF certificate that anyone can verify online.

![Dashboard Mockup](./assets/dashboard_mockup.png)

---

## 🚀 What it does

- **🤖 AI triage**: Gemini reads the prompt and decides whether it must run now or can wait, and for how long (1–48h).
- **📈 P30 scheduling**: a task runs only when grid carbon intensity is at or below the 30th percentile of the
  next 48 hours (the live National Grid ESO forecast for the UK).
- **🌐 Region shifting**: deferrable tasks can move to whichever region currently has the lowest carbon + latency score.
- **⏸️ Pause and resume**: tasks that wait are re-checked every 60 seconds and run as soon as their grid turns
  green, or at their deadline at the latest.
- **🔐 Signed certificates**: a PDF with the measured figures, Gemini's reasoning and a QR code. The verification
  page re-checks an HMAC-SHA256 signature over those figures, so an edited certificate fails.
- **🛡️ Demo-safe**: input limits, a per-IP rate limit, and a production mode that refuses to start with unsafe settings.

## 📏 What is real and what is estimated

| Figure | Source |
| :--- | :--- |
| UK carbon intensity, 48h forecast, P30 threshold, generation mix | **Live** — National Grid ESO Carbon Intensity API |
| Germany intensity and generation mix | **Live mix** from [Energy-Charts](https://energy-charts.info) (Fraunhofer ISE, CC BY 4.0), 15-minutely and ~1–2 h behind; intensity **estimated** from the mix with National Grid ESO emission factors |
| USA West (California) intensity and generation mix | **Live** — California ISO "Today's Outlook": CAISO's reported CO₂ emissions ÷ demand, every 5 minutes |
| Germany and USA West P30 threshold | Neither source publishes a carbon forecast, so P30 is the 30th percentile of the **measured** past 1–2 days, and the chart shows that history |
| India intensity | **Simulated** time-of-day model (no free live feed), labelled "Sim" throughout the app. Germany or USA West also fall back to this, labelled, if their feed is down |
| AI triage decision and model output | **Live** — Google Gemini |
| Tokens processed per task | **Measured** — reported by Gemini |
| Energy per task | **Estimated** — tokens × `ENERGY_WH_PER_1K_TOKENS` (default 0.3 Wh per 1,000 tokens) |

**How savings are calculated** (shown on every certificate):

```
energy     = tokens / 1000 × 0.3 Wh
baseline   = energy × UK grid intensity when the task was submitted   ("run it now")
actual     = energy × grid intensity where and when it actually ran
saved      = baseline − actual        (0 for urgent tasks)
```

Per-task figures are small (milligrams of CO₂), because one Gemini call uses little energy. The point is the
*percentage* reduction, which scales to large batch workloads. Figures are estimates for demonstrating
carbon-aware scheduling, not audited emissions accounting.

---

## 🛠️ Tech stack

| Component | Technology |
| :--- | :--- |
| **Frontend** | React 19, Vite, Tailwind CSS v4, Framer Motion, Recharts, Lucide |
| **Backend** | FastAPI, SQLModel, Pydantic v2 |
| **Orchestration** | LangGraph (triage → scheduler), Google Gemini (`gemini-3.5-flash-lite` by default) |
| **Data source** | UK Carbon Intensity API (National Grid ESO) |
| **Database** | SQLite locally, PostgreSQL in production |
| **Certificates** | fpdf2, qrcode, HMAC-SHA256 |

---

## 🏁 Run locally

You need Python 3.12 and Node.js 22 or newer.

**1. Backend** (http://localhost:8000)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env      # then put your Gemini key in .env
.\venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

On macOS/Linux use `venv/bin/python` and `cp`. Without a Gemini key the app still runs, using a built-in mock
model, and certificates say so.

**2. Frontend** (http://localhost:3006)

```powershell
cd frontend
npm install
npm run dev -- --port 3006
```

---

## ☁️ Deploy to Render

The repo includes a [`render.yaml`](./render.yaml) Blueprint that creates a Postgres database, the API and the
static frontend.

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo.
3. When asked for values, use the service URLs Render shows (you can fill them in after the first deploy and
   redeploy):
   - `GOOGLE_API_KEY`: your Gemini key
   - `FRONTEND_URL` and `ALLOWED_ORIGINS`: the frontend URL, e.g. `https://green-compute.onrender.com`
   - `VITE_API_URL`: the API URL, e.g. `https://green-compute-api.onrender.com`
4. `SECRET_KEY` is generated by Render. Keep it: changing it invalidates every certificate already issued.

Notes for the free plan: the API sleeps after 15 minutes without traffic and takes ~1 minute to wake (the
dashboard shows "API offline" meanwhile, and paused tasks are picked up again when it wakes). Free Postgres
databases expire after a time limit, so upgrade the database if certificates must stay verifiable long-term.

Any other host works the same way: run the backend with the variables in
[`backend/.env.example`](./backend/.env.example) and `ENVIRONMENT=production`, and build the frontend with
`VITE_API_URL` set.

---

## 🎬 Demo script

1. **Dashboard**: the live UK forecast, its P30 line, and whether the grid is currently green.
2. **Compute**: submit an *urgent* prompt; it runs immediately and saves 0 g, which is honest.
3. Submit a *deferrable* prompt with region **Auto**; it runs in the greenest region, or pauses if none is green.
4. Expand the task: Gemini's triage reasoning, the routing decision, the measurements and the real output.
5. **Certificate**: open the PDF, scan its QR code with a phone, and see the verification page confirm it.
6. Change one character of the `sig=` value in the verify link: the page reports it as not verified.

---

## 📁 Project structure

- `backend/app/main.py`: API routes and the background worker.
- `backend/app/agents/`: the LangGraph decision graph (Gemini triage, then grid-aware scheduling).
- `backend/app/services/task_runner.py`: runs a task on Gemini and records its measurements and signature.
- `backend/app/core/`: settings, grid data providers, emissions maths, model selection.
- `backend/app/utils/`: certificate PDF and HMAC signing.
- `frontend/src/`: React dashboard (`App.tsx`), API client (`api.ts`), verification page (`pages/`).
- `PROJECT_GUIDE.md`: long-form technical write-up for presentations.

---

## ⚖️ License

Distributed under the MIT License.

---

Developed with ❤️ for **Sustainable AI**.
