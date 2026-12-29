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
Copy `.env.example` only once, or you will overwrite your settings. In `.env`, set `JWT_SECRET` to the generated value (required). Set `DEVICE_KEY` to a second generated value if you will use the camera. For checkout, also configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` with Razorpay **Test Mode** values. Live keys are intentionally rejected; leave these blank to run the app without checkout.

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

### Test checkout

Choose **Pay now** through Razorpay Standard Checkout or **Pay at pickup**.
Pay-at-pickup places the order immediately and collects payment at the vendor
counter when the customer collects the food. Online orders enter the vendor
queue only after the backend verifies the callback signature and confirms the
payment is captured. The cart processes each shop separately; each shop is a
separate order/payment and its items leave the cart only after that order has
been placed or its online payment confirmed.

Generate a test key pair in the Razorpay Dashboard and set the three Razorpay
variables in `backend/.env`. Configure webhook events `payment.captured` and
`payment.failed` with the same webhook secret. Razorpay cannot deliver webhooks
to `localhost`; use a publicly reachable development tunnel or staging URL
ending in `/api/payments/webhook` to test webhook delivery. Browser callback
verification also checks payment status directly with Razorpay.

Unpaid online reservations expire after ten minutes and stock is released.
Pay-at-pickup orders reserve stock until the vendor completes collection.
Unpaid pay-at-pickup orders can be cancelled in the existing 60-second window;
online paid orders cannot be cancelled in-app because refunds are not
implemented. Captured online payments arriving after stock was released are
flagged for admin refund review. Admin sales include only collected orders
marked paid and show gross order value, not settlement or vendor net earnings.
Older orders created before payment tracking are marked as legacy, so they do
not appear as paid sales or as owing payment at pickup.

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
- `cd backend && npm test`: payment/stock races, access control, AI guard rails (with a stand-in model)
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
- Payments are limited to Razorpay Test Mode. Refunds, commissions and vendor
  settlements are not implemented.

## Licence note
The detector uses Ultralytics YOLOv8, which is AGPL-3.0. Check its terms before choosing a licence for this repo.
