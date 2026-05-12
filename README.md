# Backend Ledger Service

A Node.js + Express + PostgreSQL backend service that implements a basic ledger-driven money transfer system.

This project is designed around a core accounting idea: **balance is derived from immutable ledger entries**, not updated directly in an account document. That makes transaction history auditable and easier to reason about.

---

## What This Project Does

- Handles user registration, login, and logout with JWT-based authentication
- Creates user accounts and fetches account balances
- Executes account-to-account transfers with idempotency support
- Stores debit/credit entries in a ledger collection
- Sends email notifications for registration and successful transactions
- Supports a protected system-only route for initial funding

---

## Tech Stack

- **Runtime:** Node.js
- **Framework:** Express
- **Database:** PostgreSQL
- **ORM:** Prisma
- **Cache / Fast store:** Redis
- **Queue:** BullMQ (Redis-backed)
- **Auth:** JWT + cookie/header token support
- **Password hashing:** bcryptjs
- **Email:** Nodemailer (Gmail OAuth2)
- **Config:** dotenv

---

## Architecture Overview

The code follows a clean layered structure:

- `server.js`
  - Loads environment variables
  - Connects to PostgreSQL (via Prisma)
  - Connects to Redis
  - Starts email queue worker
  - Starts Express server on port `3000`

- `src/app.js`
  - Express app configuration
  - Middleware setup (`express.json`, `cookie-parser`)
  - Route mounting

- `src/routes/*.routes.js`
  - Endpoint definitions
  - Middleware composition (auth/system auth)
  - Controller wiring

- `src/controllers/*.controller.js`
  - Request validation
  - Core API flow
  - Uses Prisma client for DB access
  - Enqueues email jobs after business actions

- `prisma/schema.prisma`
  - Database schema and enums
  - Relation and index definitions
  - Source of truth for PostgreSQL structure

- `src/middleware/auth.middleware.js`
  - Token verification
  - Blacklist checks
  - User loading and authorization guard

- `src/services/email.service.js`
  - Nodemailer transporter setup
  - Reusable email send wrappers

---

## Core Domain Model

### 1) User (`User` in Prisma schema)
- Fields: `email`, `name`, `password`, `systemUser`
- Passwords are hashed in controller/service layer using `bcryptjs`

### 2) Account (`Account` in Prisma schema)
- Fields: `userId`, `status`, `currency`
- Account status enum: `ACTIVE`, `FROZEN`, `CLOSED`
- Balance is derived from ledger aggregates in query logic

### 3) Transaction (`Transaction` in Prisma schema)
- Fields: `fromAccountId`, `toAccountId`, `status`, `amount`, `idempotencyKey`
- Status enum: `PENDING`, `COMPLETED`, `FAILED`, `REVERSED`
- `idempotencyKey` is unique to prevent duplicate processing

### 4) Ledger (`Ledger` in Prisma schema)
- Fields: `accountId`, `amount`, `transactionId`, `type`
- Type enum: `CREDIT`, `DEBIT`
- Entries are append-only by business rule (no update/delete routes exposed)

### 5) Token Blacklist (`TokenBlacklist` in Prisma schema)
- Stores logged-out JWTs
- Redis key TTL is set to 3 days for fast blacklist checks

---

## Authentication & Authorization Flow

### Login/Register
- User receives JWT signed with `JWT_SECRET` (`expiresIn: 3d`)
- Token is returned in response and also set in cookie (`token`)

### Protected routes
- Token is read from:
  - `req.cookies.token`, or
  - `Authorization: Bearer <token>`
- Middleware validates:
  1. Token exists
  2. Token is not blacklisted (Redis-first check, DB fallback)
  3. JWT is valid
  4. User exists

### Logout
- Token is inserted into blacklist collection
- Token is also cached in Redis for fast rejection
- Cookie is cleared

### Email queue
- Registration and transaction emails are enqueued as BullMQ jobs
- Worker process consumes jobs and sends emails via Nodemailer
- API responses are not blocked by SMTP latency or transient failures

### Balance reads (cache-aware)
- `GET /api/accounts/balance/:accountId` first checks Redis cache
- On cache miss, balance is derived from ledger and cached with short TTL
- After successful debit/credit transaction, both account balance cache keys are invalidated

### System user guard
- Separate middleware checks `systemUser === true`
- Used for initial-funding endpoint

---

## Transaction Processing Design

The transfer logic in `createTransaction` implements a defensive, ledger-first flow:

1. Validate required fields (`fromAccount`, `toAccount`, `amount`, `idempotencyKey`)
2. Validate account IDs exist
3. Check idempotency key:
   - `COMPLETED` => return already processed
   - `PENDING` => return still processing
   - `FAILED`/`REVERSED` => instruct retry
4. Ensure both accounts are `ACTIVE`
5. Derive sender balance from ledger aggregation
6. Start PostgreSQL transaction via Prisma
7. Create transfer record with `PENDING`
8. Insert DEBIT ledger entry for sender
9. Insert CREDIT ledger entry for receiver
10. Mark transfer `COMPLETED`
11. Commit DB transaction
12. Send success email

This gives atomic DB consistency for transaction + ledger writes while keeping email sending asynchronous.

---

## API Endpoints

Base URL: `http://localhost:3000`

### Health
- `GET /`
  - Returns service status text

### Auth
- `POST /api/auth/register`
  - Body: `{ "email": "...", "password": "...", "name": "..." }`
- `POST /api/auth/login`
  - Body: `{ "email": "...", "password": "..." }`
- `POST /api/auth/logout`
  - Requires token (cookie or bearer)

### Accounts (Protected)
- `POST /api/accounts/`
  - Creates account for logged-in user
- `GET /api/accounts/`
  - Lists logged-in user accounts
- `GET /api/accounts/balance/:accountId`
  - Returns computed balance from ledger

### Transactions
- `POST /api/transactions/` (Protected)
  - Body:
    ```json
    {
      "fromAccount": "accountObjectId",
      "toAccount": "accountObjectId",
      "amount": 100,
      "idempotencyKey": "unique-client-generated-key"
    }
    ```
- `POST /api/transactions/system/initial-funds` (System user only)
  - Body:
    ```json
    {
      "toAccount": "accountObjectId",
      "amount": 1000,
      "idempotencyKey": "unique-client-generated-key"
    }
    ```

---

## Environment Variables

Create a `.env` file in `backend-ledger`:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/backend_ledger?schema=public
REDIS_URL=redis://127.0.0.1:6379
JWT_SECRET=your_jwt_secret

EMAIL_USER=your_email@gmail.com
CLIENT_ID=your_google_oauth_client_id
CLIENT_SECRET=your_google_oauth_client_secret
REFRESH_TOKEN=your_google_oauth_refresh_token
```

---

## Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Add `.env` with required values
3. Ensure PostgreSQL and Redis are running
4. Run Prisma generate and migrations:
   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   ```
5. Start in development:
   ```bash
   npm run dev
   ```
6. Or start in production mode:
   ```bash
   npm start
   ```

Server starts on: `http://localhost:3000`

---

## Interview Guide

For interview speaking notes and Q&A prep, see `INTERVIEW_GUIDE.md`.

---

## Current Gaps / Improvement Backlog

These are useful to discuss transparently in interviews:

1. `PORT` is hardcoded (`3000`) instead of configurable via env.
2. Transaction endpoint currently validates account existence but should also enforce that `fromAccount` belongs to `req.user`.
3. Controller-level input validation can be strengthened (schema validator like Joi/Zod).
4. Global error middleware and async error wrappers are missing.
5. Logging is `console.log` based (needs structured logging).
6. No automated tests yet (`test` script is placeholder).
7. `cookieparser` dependency appears redundant with `cookie-parser`.
8. Add queue dashboard/monitoring and DLQ strategy for failed email jobs.

---

## Suggested Future Enhancements

- Add unit + integration tests (Jest + Supertest)
- Add rate limiting and security middleware (Helmet, CORS config, request limits)
- Add transaction history APIs and pagination
- Add per-account currency handling and validation
- Add observability (request IDs, metrics, tracing)
- Add CI pipeline with lint/test checks
- Add Redis key namespacing and metrics for cache hit/miss ratio
- Add periodic cleanup job for old blacklist rows in PostgreSQL

---

## Project Scripts

- `npm run dev` - start with nodemon
- `npm start` - start with node

---

## Folder Structure

```text
backend-ledger/
  server.js
  package.json
  prisma/
    schema.prisma
  src/
    app.js
    config/
      prisma.js
      redis.js
    controllers/
      auth.controller.js
      account.controller.js
      transaction.controller.js
    middleware/
      auth.middleware.js
    queue/
      email.queue.js
      email.worker.js
    routes/
      auth.routes.js
      account.routes.js
      transaction.routes.js
    services/
      email.service.js
```

---

## License

ISC

---

## Created By

Vaidik Singh Parihar

---

## AI Tools Used

- Cursor AI (for code assistance and refactoring support)
- OpenAI Codex (via Cursor agent workflows)
- ChatGPT (for architecture notes and README refinement)

