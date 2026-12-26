# SmartBite

Cafeteria ordering with a menu assistant, vendor copilot, demand forecast and occupancy count.

```
Angular 21 ── Express 5 API (Node, TypeScript) ── PostgreSQL + pgvector
                 │            │
              Ollama     FastAPI + LightGBM
                 ▲
camera ── YOLOv8 script ── person count ──> API
```

## Run locally
Needs Node 22.12+, Python 3.11+, Docker and [Ollama](https://ollama.com).

```bash
ollama pull llama3.2 && ollama pull nomic-embed-text
docker compose up -d

cd backend
cp .env.example .env      # set JWT_SECRET and DEVICE_KEY
npm install && npm run db:migrate && npm run db:seed && npm run db:embed
npm run dev

cd ../ml                  # new terminal
pip install -r requirements.txt && python train.py
uvicorn main:app --port 8000

cd ../frontend            # new terminal
npm install && npm start  # http://localhost:4200

cd ../vision              # optional, new terminal
pip install -r requirements.txt
DEVICE_KEY=<same as backend> python detector.py
```

Demo logins (password `demo1234`): `employee@demo.test`, `south@demo.test`, `grill@demo.test`.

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
- `cd ml && pytest`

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
