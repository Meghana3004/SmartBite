# SmartBite Repository Overview

SmartBite is a cafeteria ordering platform with employee ordering, vendor order
management, AI-assisted recommendations, demand forecasting, camera-based
occupancy counting, dashboards and notifications.

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | Angular 21, TypeScript, Tailwind CSS, Chart.js |
| Backend | Express 5, TypeScript, Zod, JWT |
| Database | PostgreSQL 16 with pgvector |
| AI | Ollama, `llama3.2`, `nomic-embed-text` |
| Forecasting | Python, FastAPI, LightGBM |
| Vision | Python, Ultralytics YOLOv8 |
| Infrastructure | Docker and Docker Compose |
| Production web server | Nginx |

The main architecture is:

```text
Angular
  -> Express REST API
  -> PostgreSQL + pgvector
  -> Ollama for AI
  -> FastAPI/LightGBM for forecasts

Camera -> YOLOv8 -> person count -> Express API
```

## Project Structure

- `frontend/` - Angular user interface
- `backend/` - Express REST API
- `backend/db/` - database migration, demo data seeding and vector embeddings
- `backend/src/modules/` - feature-specific backend routes and services
- `ml/` - demand forecasting model training and API
- `vision/` - webcam/person-counting program
- `docker-compose.yml` - development PostgreSQL
- `docker-compose.prod.yml` - complete production-style stack
- `DEPLOY.md` - one-server deployment guide
- `README.md` - local setup and operating instructions

---

# User Roles

## EMPLOYEE

Employees are cafeteria customers.

### Authentication

- Employees can register an account or log in.
- Self-registration always creates an `EMPLOYEE`.
- The request cannot set or change the role.
- Passwords are hashed using bcrypt.
- A successful login creates an eight-hour JWT.
- The frontend stores the JWT and basic user information in `sessionStorage`.
- Protected APIs return `401` for missing or invalid authentication and `403`
  for an authenticated user without the required role.

Authentication is implemented in:

- `backend/src/modules/auth/auth.routes.ts`
- `frontend/src/app/core/auth.service.ts`

### Shop and menu browsing

Employee shop data includes:

- Shop name and description
- Address
- Rating
- Average menu price
- Menu items
- Item description
- Item price
- Vegetarian/non-vegetarian status
- Stock
- Rating and review count
- Customisable flag
- Image URL

Shop routes are implemented in `backend/src/modules/shops/shops.routes.ts`.

The employee UI can:

- Browse all shops
- Open each shop's menu
- Search by item name or description
- Filter items as all, vegetarian, non-vegetarian or bestseller
- View item ratings
- Add items to the cart
- Select quantities up to available stock

Menu behavior is implemented in
`frontend/src/app/menu/menu.component.ts`.

### Cart

The cart:

- Remains in browser `localStorage`
- Tracks quantities
- Calculates the displayed total
- Groups items by shop
- Creates one order per shop
- Keeps successfully ordered items until the shop order is accepted
- Clears the cart only after successful order submission

The frontend displayed price is informational. The backend obtains and stores
the authoritative price from the database.

Cart implementation:

- `frontend/src/app/cart/cart.service.ts`
- `frontend/src/app/cart/cart.component.ts`

### AI menu assistant

Employees can ask natural-language questions such as:

- “Something vegetarian under 80”
- “Light breakfast”
- “Spicy filling lunch”
- “Something cheap”

The assistant:

1. Uses Ollama to extract `vegOnly` and `maxPriceRupees`.
2. Applies code-level safeguards for explicit phrases such as “veg”,
   “vegetarian”, “under”, “below”, “within”, “less than” or “max”.
3. Converts the question to a vector with `nomic-embed-text`.
4. Searches menu embeddings using pgvector cosine similarity.
5. Applies stock, vegetarian and budget constraints in SQL.
6. Allows Ollama to choose up to three recommendations.
7. Removes hallucinated item IDs.
8. Uses database names and prices rather than model-generated values.

The assistant never trusts the model for the price or exact item identity.

Implementation:
`backend/src/modules/assistant/assistant.service.ts`.

### Order lifecycle

An employee order moves through:

```text
AWAITING_PAYMENT -> PLACED -> PREPARING -> READY -> PICKED_UP
```

An order can become `CANCELLED` if checkout expires before payment is captured.

Status meanings:

- `AWAITING_PAYMENT`: stock is reserved while the employee completes payment
- `PLACED`: online payment is verified, or the employee chose pay-at-pickup
- `PLACED`: payment has been verified and the order entered the vendor queue
- `PREPARING`: the vendor started preparing it
- `READY`: the vendor marked it ready for pickup
- `PICKED_UP`: the vendor confirmed collection
- `CANCELLED`: checkout expired or the employee cancelled an unpaid pickup-payment
  order within the 60-second window

The employee can:

- See active orders
- See ordered items
- See the shop name
- See queue position
- See a rough estimate
- See the six-digit pickup code after the order is ready

The order-status page is implemented in
`frontend/src/app/home/home-page.component.html`.

### Order polling and notifications

- Employee order status is polled every five seconds.
- Observed statuses are stored in browser `localStorage`.
- A browser notification is created when an order changes to `READY`.
- Notifications can be marked read, deleted or cleared.
- Notifications are browser-local.
- On logout, cart, notification and order-status browser data are removed.

Notification implementation:

- `frontend/src/app/notification/notification.service.ts`
- `frontend/src/app/app.ts`
- `frontend/src/app/notification/notification.component.ts`

### Cafeteria occupancy

Employees can see:

- Whether the latest camera reading is considered live
- Current person count
- Configured seating capacity
- A generic seat grid

A camera reading is live for one minute after it arrives.

The interface does not identify individual seats or people. It only fills a
matching number of generic seats.

The occupancy UI is implemented in
`frontend/src/app/home/seat-map.component.ts`.

### Employee dashboard

The dashboard displays:

- Seven-day demand forecast
- Predicted units for tomorrow per shop
- Vendor preparation time
- Hourly occupancy heatmap
- Notes based on forecast and occupancy

Implementation:

- `frontend/src/app/dashboard/dashboard.component.ts`
- `frontend/src/app/dashboard/dashboard.component.html`

---

## VENDOR

There are two seeded vendors:

- South Counter
- Grill Counter

A vendor is attached to one shop through `shops.owner_id`.

The vendor can only see and modify orders belonging to its own shop. Vendor
isolation is enforced in SQL and is not left only to frontend navigation.

Vendor routes are implemented in
`backend/src/modules/orders/orders.routes.ts`.

### Incoming orders

The vendor screen shows:

- Order ID
- Status
- Ordered item names
- Quantities
- Open orders in `PLACED`, `PREPARING` or `READY` status

Vendor orders are polled every five seconds.

The vendor can:

1. Change `PLACED` to `PREPARING`
2. Change `PREPARING` to `READY`
3. Enter the customer's six-digit pickup code
4. Change `READY` to `PICKED_UP`

The vendor never receives the pickup code from the order-list API. The
customer must communicate the code.

Implementation:
`frontend/src/app/pages/vendor.ts`.

### Tomorrow's demand

A vendor can see:

- The forecast date
- Predicted quantity for each vendor item
- Current stock
- Shortfall, calculated as predicted demand minus stock

If the forecast service is offline, the UI reports that the forecast is
unavailable.

### Shop menu and availability

Vendors can manage menu items only for shops assigned to their account. They
can add items and update names, descriptions, prices, vegetarian status, stock,
customisability and availability. Items are paused rather than deleted so past
orders keep valid item references. Vendor menu API writes are scoped by
`shops.owner_id`; supplying another shop's item or shop ID does not grant
access.

### Vendor AI copilot

The vendor copilot is tool-based.

It can retrieve:

- Forecast for today or up to seven days ahead
- Current stock
- Open orders

Tool calls are authorized using the logged-in vendor ID. The tools do not
accept a shop or vendor ID selected by the model or request.

This prevents one vendor's copilot from retrieving another vendor's data.

Implementation:

- `backend/src/modules/copilot/copilot.service.ts`
- `frontend/src/app/pages/vendor-insights.ts`

---

## ADMIN

`ADMIN` is present in:

- The database role constraint
- The backend role type
- The frontend role type
- Insights and occupancy authorization

The admin role is fully integrated in authentication, routing and backend
authorization.

The admin page includes:

- Business overview cards
- User account listing and account creation
- Role and name management
- Shop listing and shop creation
- Vendor ownership and shop address management
- Read-only cross-vendor menu and order views
- Per-shop completed order counts and gross completed order value
- Today's gross completed order value, open orders and operational indicators

Menu maintenance belongs to each vendor, and order progression belongs to the
vendor fulfilling that order. Admin APIs are read-only for menus and orders;
admins cannot change vendor menu items or order statuses. In a production
platform, exceptional support interventions should be separate audited
actions with a reason, not part of routine order fulfillment.

Sales figures are derived from `PICKED_UP` orders with `payment_status = PAID`.
They represent gross order value, not vendor net earnings or payout balances.
Orders created before payment tracking are marked legacy and excluded from
payment-based sales totals.
Captured payments arriving after an expired stock reservation are flagged for
admin refund review. The project does not implement refunds, commissions or
settlement accounting.

### Payment checkout

Employee checkout offers Pay now (Razorpay Standard Checkout in test mode) or
Pay at pickup. The latter creates a `PLACED` order immediately, without
requiring provider credentials; the vendor confirms collection and payment
when handing over the food. Unpaid pickup-payment orders can be cancelled
within the existing 60-second window.
Orders predating payment tracking are labeled legacy and are not assumed paid
or due at pickup.

For online checkout, the server creates provider orders using database prices
and atomically reserves stock.
The browser callback is not trusted by itself: the API verifies its HMAC
signature and confirms the payment is captured with Razorpay before changing
the order from `AWAITING_PAYMENT` to `PLACED`. Signed `payment.captured` and
`payment.failed` webhooks are verified against the raw request body and
deduplicated by provider event ID.

Unpaid online reservations expire after ten minutes. Before releasing stock, the
expiry worker checks the provider order for captured payments. If capture
arrives after stock was released, the payment is marked `REFUND_REQUIRED` and
the admin overview surfaces it for manual action. This project intentionally
does not initiate refunds. Paid orders cannot be cancelled in-app until a
refund flow exists. Razorpay keys are backend-only; only a Test Mode key ID is
returned to the checkout UI. Webhook delivery requires a public URL or tunnel;
Razorpay cannot deliver webhook events to localhost.

The cart retains one order per shop, processing shops sequentially. Online
payment happens separately for each vendor, avoiding a single platform payment
for independent third-party vendors.

The admin cannot demote the final admin account. This protects the system from
losing all admin access.

Admin management endpoints are isolated in `/api/admin` and require the
`ADMIN` role.

---

# Database

The schema is in `backend/db/schema.sql`.

## Users

Stores:

- ID
- Email
- Name
- bcrypt password hash
- Role

Email addresses are unique.

Roles are:

- `EMPLOYEE`
- `VENDOR`
- `ADMIN`

## Shops

Stores:

- Name
- Description
- Owner
- Address
- Rating
- Image URL

Each shop belongs to a vendor through `owner_id`.

## Menu Items

Stores:

- Shop
- Name
- Description
- Price in paise
- Vegetarian status
- Stock
- 768-dimensional vector embedding
- Image URL
- Rating
- Review count
- Customisable flag
- Availability flag

Prices use paise to avoid floating-point currency issues.

The vector embedding comes from `nomic-embed-text`.

## Orders

Stores:

- Customer
- Shop
- Status
- Payment method (`ONLINE`, `AT_PICKUP` or `LEGACY`)
- Payment status (`UNPAID` or `PAID`)
- Total in paise
- Six-digit pickup code
- Idempotency key
- Creation time
- Ready time
- Pickup-confirmation time (`picked_up_at`)

There is a unique constraint combining:

```text
user_id + idempotency_key
```

This prevents retries from creating duplicate orders.

## Order Items

Stores:

- Order
- Menu item
- Quantity
- Price at purchase time

The purchase price is retained if the menu price later changes.

## Occupancy Readings

Stores:

- Person count
- Recording timestamp

---

# Database Commands

## `npm run db:migrate`

Runs `backend/db/migrate.ts`.

It reads `backend/db/schema.sql` and creates or updates database tables,
columns, constraints and indexes.

Run it after starting PostgreSQL.

## `npm run db:seed`

Runs `backend/db/seed.ts`.

It creates four demo accounts:

| Account | Role | Password |
|---|---|---|
| `employee@demo.test` | Employee | `demo1234` |
| `south@demo.test` | Vendor | `demo1234` |
| `grill@demo.test` | Vendor | `demo1234` |
| `admin@demo.test` | Admin | `demo1234` |

It also creates:

- South Counter and its menu
- Grill Counter and its menu
- Made-up addresses
- Made-up ratings and review counts
- Made-up customisable flags

The seed script requires PostgreSQL to be running and should be run after
`db:migrate`.

It is intended only for development or made-up demo data.

### Seeded South Counter items

| Item | Price | Vegetarian | Initial stock |
|---|---:|---|---:|
| Idli Sambar | ₹40 | Yes | 50 |
| Masala Dosa | ₹70 | Yes | 40 |
| Curd Rice | ₹60 | Yes | 30 |

### Seeded Grill Counter items

| Item | Price | Vegetarian | Initial stock |
|---|---:|---|---:|
| Paneer Roll | ₹90 | Yes | 25 |
| Chicken Sandwich | ₹110 | No | 20 |
| Egg Roll | ₹75 | No | 25 |

## `npm run db:embed`

Runs `backend/db/embed.ts`.

It:

1. Reads every menu item's name and description.
2. Sends text to Ollama's embedding API.
3. Stores the 768-dimensional vector in PostgreSQL.

Run it after seeding or whenever descriptions or the embedding model change.

The normal setup sequence is:

```bat
npm run db:migrate
npm run db:seed
npm run db:embed
```

---

# Ordering Concurrency and Correctness

The ordering implementation is in
`backend/src/modules/orders/orders.service.ts`.

## Stock updates

Stock decrement and validation happen in one SQL statement:

```sql
UPDATE menu_items
SET stock = stock - $1
WHERE id = $2
  AND shop_id = $3
  AND stock >= $1
  AND is_available
```

If two customers request the final item:

- One update succeeds
- The other receives `409 Conflict`
- Stock cannot become negative

## Idempotency

The employee sends an `Idempotency-Key` header containing a UUID.

The key is unique per shop and remains stable until the relevant cart state
changes.

The same request:

- Reuses the existing order
- Returns the same order ID
- Avoids duplicate stock decrements
- Avoids duplicate order items

## Deadlock avoidance

The order service:

- Deduplicates items
- Merges repeated quantities
- Sorts item IDs

This gives database updates a consistent order and reduces deadlock risk.

## Cancellation

Canceling an order:

- Requires employee ownership
- Requires `PLACED` status
- Requires an order less than 60 seconds old
- Restores each item's stock
- Can succeed only once

## Pickup verification

Pickup confirmation:

- Requires ownership by the relevant vendor
- Requires `READY` status
- Requires the correct six-digit code
- Uses a 20-request-per-minute pickup rate limit
- Becomes invalid after the order is picked up

## Cafeteria Queue Management

### Current implementation

- Each shop has its own queue; orders at one vendor do not block another shop.
- Orders are ordered by creation time, with order ID as a tie-breaker.
- Queue position counts earlier orders in `PLACED` or `PREPARING` status from
  the last day.
- Employee and vendor order lists refresh every five seconds.
- The employee sees a rough estimate based on queue position (four minutes
  per order), not a learned or vendor-confirmed preparation estimate.
- Vendors move an order from `PLACED` to `PREPARING` to `READY`, then confirm
  handover with the employee's pickup code.
- Employees may cancel their own `PLACED` order during the 60-second
  cancellation window; the service restores stock transactionally.

### Typical production design

A robust cafeteria queue normally partitions work by kitchen/counter, accepts
or rejects each order promptly, and uses an explicit state machine such as
`PLACED -> ACCEPTED -> PREPARING -> READY -> PICKED_UP`, with cancellation and
rejection rules. A kitchen display should sort work by accepted time and show
items, quantities, promised pickup time and elapsed preparation time. The
employee app should receive changes through push/SSE/WebSocket updates (or
short polling as a simpler fallback), while the backend remains the source of
truth.

Useful production additions include counter opening hours, preparation
capacity and pause controls, per-item availability, dynamic ETAs based on
recent prep times and queue workload, alerts for overdue orders, and an
auditable exception/support workflow. Payments and refunds should have their
own persisted transaction state; a pickup status alone is not proof of
payment or vendor payout.

---

# Demand Forecasting

Forecasting code is in `ml/`.

The model:

- Uses LightGBM with a Poisson objective
- Trains on synthetic orders
- Uses item, weekday and month as features
- Trains for 300 rounds
- Stores the model as `ml/model.txt`

Synthetic demand depends on:

- Item
- Day of week
- Month
- A seasonal adjustment for Curd Rice
- Seeded random Poisson noise

The FastAPI endpoint is:

```text
GET /forecast?date=YYYY-MM-DD&item=ItemName
```

It:

- Returns only known item names
- Ignores unknown names
- Returns an empty object when no known names exist
- Rounds predictions to integers

The Docker image trains the model when it is built.

Recorded local accuracy on synthetic data is:

| Method | Mean absolute error |
|---|---:|
| LightGBM | 3.65 |
| Same day last week | 4.86 |

These figures demonstrate the pipeline and do not measure real-world accuracy.

---

# General Insights API

The insights endpoint is
`backend/src/modules/insights/insights.routes.ts`.

It combines:

- Seven-day forecast demand
- Predicted demand by shop for tomorrow
- Average preparation time for the last seven days
- Hourly average occupancy
- Cafeteria capacity

It is available to `EMPLOYEE`, `VENDOR` and `ADMIN`.

If the ML service is unavailable:

- Forecast arrays are omitted
- Preparation and occupancy data can still be returned
- Vendor forecast requests return `503`

---

# Camera Occupancy

The vision program is `vision/detector.py`.

It:

- Loads YOLOv8 Nano
- Detects only people
- Processes a webcam index, video file or image source
- Uses every third video frame
- Keeps the latest 15 person counts
- Reports the median count every five seconds
- Sends only the integer count to the backend
- Does not send video or images

The backend:

- Requires a matching `DEVICE_KEY`
- Compares key lengths and values with timing-safe comparison
- Validates the count from zero through 1,000
- Stores the reading in PostgreSQL
- Marks readings older than one minute as offline

No accuracy benchmark or false-positive/false-negative measurement is included.

---

# API Endpoints

## Authentication

```text
POST /api/auth/register
POST /api/auth/login
```

## Shops

```text
GET /api/shops
GET /api/shops/:id
```

## Employee Orders

```text
POST /api/payments/checkout
POST /api/payments/verify
POST /api/payments/webhook (Razorpay, raw signed body)
GET /api/orders
POST /api/orders/:id/cancel
```

The checkout request includes `paymentMethod: ONLINE | AT_PICKUP`.
`POST /api/orders` is retired and returns `410 Gone`; unpaid orders must not
enter the vendor queue.

## Vendor Orders

```text
GET /api/vendor/orders
GET /api/vendor/menu
POST /api/vendor/menu
PATCH /api/vendor/menu/:id
PATCH /api/vendor/orders/:id/status
POST /api/vendor/orders/:id/pickup
GET /api/vendor/forecast
POST /api/vendor/copilot
```

## AI Assistant

```text
POST /api/assistant
```

## Occupancy

```text
POST /api/occupancy
GET /api/occupancy
```

The POST endpoint requires `DEVICE_KEY`. The GET endpoint requires a valid role.

## Insights

```text
GET /api/insights
```

## Admin

```text
GET    /api/admin/summary
GET    /api/admin/users
POST   /api/admin/users
PATCH  /api/admin/users/:id
GET    /api/admin/shops
POST   /api/admin/shops
PATCH  /api/admin/shops/:id
GET    /api/admin/menu
GET    /api/admin/orders
GET    /api/admin/vendor-sales
```

Every admin endpoint requires the `ADMIN` role. The admin API provides account
management, shop and vendor assignment management, read-only menu/order
oversight and gross completed-sales reporting by vendor shop. Vendor menu
updates and order progression are available only through vendor-scoped routes.

---

# Frontend Routing

Routes are declared in `frontend/src/app/app.routes.ts`.

| Route | Allowed role | Feature |
|---|---|---|
| `/login` | Everyone | Login/register/demo login |
| `/` | Employee | Active orders, occupancy and insights |
| `/shops` | Employee | Shop list and AI assistant |
| `/menu/:shopId` | Employee | Shop menu and cart |
| `/notifications` | Employee | Notification center |
| `/vendor` | Vendor | Incoming orders, forecast and copilot |
| `/admin` | Admin | Accounts, shops, menu, orders and operations |

Frontend route guards improve navigation but are not the authorization
boundary. The backend verifies every protected request.

---

# Security and Validation

Backend hardening includes:

- Helmet security headers
- Zod request validation
- bcrypt password hashing
- JWT signature and role verification
- Eight-hour JWT expiry
- Authentication rate limiting
- AI request rate limiting
- Pickup-code guessing rate limiting
- Timing-safe camera key comparison
- Parameterized SQL queries
- Database role constraints
- Vendor ownership checks in SQL
- JSON request-size limit

The JWT uses `HS256`.

The environment secrets are:

- `JWT_SECRET`: signs sessions
- `DEVICE_KEY`: authenticates camera devices
- `DB_PASSWORD`: PostgreSQL password
- `OLLAMA_URL`: Ollama server
- `ML_URL`: forecast server
- `CAFETERIA_CAPACITY`: maximum visual seat capacity
- `TRUST_PROXY`: tells Express to use forwarded client IPs

---

# Deployment

Development uses:

- PostgreSQL on port `5440`
- Backend on port `3001`
- Angular on port `4200`
- Ollama on port `11434`
- ML API on port `8000`

Nginx:

- Serves Angular static output
- Proxies `/api/` to Express
- Falls back to `index.html` for Angular routes

Production runs:

- PostgreSQL
- Express API
- FastAPI/LightGBM
- Ollama
- Nginx

The production setup requires roughly 8 GB RAM and recommends HTTPS in front
of Nginx.

`frontend/Dockerfile` builds Angular first and then copies static output into
Nginx.

`backend/Dockerfile` compiles and runs the TypeScript API.

---

# Tests

Backend tests use Node's test runner and Supertest.

## Ordering tests

`backend/tests/orders.test.ts` covers:

- Two concurrent orders for the final stock item
- Parallel retries with the same idempotency key
- Stock restoration after cancellation
- Vendor isolation
- Employee role restrictions
- Pickup-code success and failure
- Single-use pickup codes

## AI tests

`backend/tests/ai.test.ts` uses stand-in HTTP services for Ollama and
forecasting.

It verifies:

- Budget and vegetarian constraints survive bad model output
- One vendor cannot retrieve another vendor's data
- Camera requests require a valid device key
- Hallucinated item IDs are removed

## ML tests

`ml/test_forecast.py` validates the forecast pipeline.

## AI evaluation

`backend/evals/assistant.eval.ts` evaluates live Ollama assistant hit rate and
latency.

---

# Local Run Summary

From the project root:

```bat
ollama pull llama3.2
ollama pull nomic-embed-text
docker compose up -d
```

Start the backend:

```bat
cd backend
npm install
npm run db:migrate
npm run db:seed
npm run db:embed
npm run dev
```

Start the frontend:

```bat
cd frontend
npm install
npm start
```

Open:

```text
http://localhost:4200
```

Demo credentials:

```text
employee@demo.test / demo1234
south@demo.test / demo1234
grill@demo.test / demo1234
admin@demo.test / demo1234
```

---

# Current Limitations

- Forecast demand is entirely synthetic.
- The ML model uses only six fixed seeded item names.
- Camera occupancy accuracy is not measured.
- The camera does not represent separate seating zones.
- Order status polling occurs every five seconds.
- Frontend route guards are not authorization; backend middleware is
  authoritative.
- Payments are restricted to Razorpay Test Mode. Refunds and payout
  reconciliation are manual/out of scope; `REFUND_REQUIRED` means an admin
  must review the captured payment.
- Sales reports show verified paid gross value of picked-up orders, not payment
  settlement, commissions or vendor net earnings.
- Queue ETAs are a fixed rough estimate; no acceptance workflow, kitchen
  display, live push updates or capacity-aware prediction exists yet.
- Admin user and shop management is implemented without account deletion or
  shop deletion. Menu and order views are read-only for admins.
- Notifications and cart state are browser-local.
- Logout clears browser cart, notification and order-status data.
- The public demo password is intended only for demo databases.
- The Ultralytics YOLOv8 component is AGPL-3.0; licensing should be reviewed
  before commercial use.
