# SmartBite

Cafeteria ordering with a menu assistant, vendor copilot, demand forecast and occupancy count.

```
Angular 21 ── Express 5 API (Node, TypeScript) ── PostgreSQL + pgvector
                 │            │
              Ollama     FastAPI + LightGBM
                 ▲
camera ── YOLOv8 script ── person count ──> API
```

## Run locally (Windows, Command Prompt)
Needs Node 22.12+, Docker Desktop, [Ollama](https://ollama.com) and, for the camera script, Python 3.11+.
Run each block from the project root.

### 1. Models and database
```bat
ollama pull llama3.2
ollama pull nomic-embed-text
docker compose up -d
docker compose ps
```
Wait until `db` shows **Up**. In `docker compose ps`, the number before `->5432` is the port to use in `DATABASE_URL`.

### 2. Backend
```bat
cd backend
copy .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
notepad .env
```
Copy `.env.example` only once, or you will overwrite your settings. In `.env`, set `JWT_SECRET` to the generated value (required). Set `DEVICE_KEY` to a second generated value if you will use the camera.

```bat
npm install
npm run db:migrate
npm run db:seed
npm run db:embed
npm run dev
```

### 3. Forecast service (in Docker)
```bat
docker build -t smartbite-ml .\ml
docker run -d --name smartbite-ml -p 127.0.0.1:8000:8000 smartbite-ml
curl "http://localhost:8000/forecast?date=2026-12-28&item=Idli%20Sambar"
docker run --rm smartbite-ml cat metrics.json
```
The build trains the model. Next time, use `docker start smartbite-ml`. After changing code in `ml`, run `docker rm -f smartbite-ml`, then build and run again.

### 4. Frontend (new terminal)
```bat
cd frontend
npm install
npm start
```
Open http://localhost:4200. The login page has one-click demo buttons. Demo logins (password `demo1234`): `employee@demo.test`, `south@demo.test`, `grill@demo.test`, `admin@demo.test`.

### 5. Camera (optional, new terminal)
```bat
cd vision
py -m pip install -r requirements.txt
set DEVICE_KEY=<same value as backend\.env, no quotes>
py detector.py
```
Next time, run only the `set` and `py detector.py` lines. Press Ctrl+C to stop.

### macOS / Linux differences
Use `cp` instead of `copy`, `export DEVICE_KEY=<value>` instead of `set`, and `python3` instead of `py`.

## Troubleshooting
| Error | Fix |
|---|---|
| `ports are not available` | Change the left port in `docker-compose.yml`, and the port in `DATABASE_URL` to match |
| `password authentication failed` | `DATABASE_URL` probably points to another PostgreSQL. Check the port |
| `'pip' is not recognized` | Use `py -m pip` |
| `No matching distribution found for torch` | Install Python 3.12, then use `py -3.12` in place of `py` for both camera commands |
| `Application Control policy has blocked this file` | A Windows security policy. On a work laptop, ask IT or use a personal machine |
| Camera script gets `401` | `DEVICE_KEY` differs from the backend's. Fix it and restart the backend |

## Design decisions
| Problem | Approach |
|---|---|
| Two people order the last item | Conditional stock update inside a transaction |
| Double-click or retry | Unique `(user_id, idempotency_key)` |
| Model ignores diet or budget | Plain rules read in code, applied as SQL filters |
| Model invents items or prices | Unknown ids dropped; prices come from the database |
| Copilot reading another vendor's data | No tool takes a vendor id; it comes from the login |
| Camera privacy | Only a person count leaves the camera machine |

## Tests and evaluation
- `cd backend && npm test`: ordering races, access control, AI guard rails (with a stand-in model)
- `cd backend && npm run eval`: assistant hit rate and latency with real Ollama
- `cd ml && pytest` (needs the Python packages installed and `python train.py` run first)

### Forecast, last 60 days held out (synthetic data)
| Method | Mean absolute error |
|---|---|
| LightGBM | 3.65 |
| Same day last week | 4.86 |

This shows the pipeline works. It says nothing about accuracy on real orders.

## Limitations
- Demand data is synthetic.
- Occupancy is a per-frame count from one camera; accuracy has not been measured.
- Order status is polled every 5 seconds.

## Licence note
The detector uses Ultralytics YOLOv8, which is AGPL-3.0. Check its terms before choosing a licence for this repo.
