# SP SellBot

**Vietnamese affiliate shopping assistant and content operations platform**

Version 2.1.0 · portfolio MVP · Node.js 24 · SQLite · optional Ollama · FFmpeg

SP SellBot is a lightweight web application for managing an affiliate storefront. Customers describe their needs and budget in Vietnamese; the system recommends relevant catalog items. An administrator manages products, tracks clicks and manually reconciled commissions, drafts promotional content, exports short videos and schedules approved posts.

**Developer:** Lê Hoàng Phú Sang — [GitHub](https://github.com/sangphu243-tech) · [LinkedIn](https://www.linkedin.com/in/sang-le-hoang-phu-29757b3b5/)

## Features

| Area | Implemented functionality |
|---|---|
| Storefront | Vietnamese keyword-based recommendations, price filtering, sample catalog, affiliate link handoff |
| Admin | Bearer-key authentication, product management, price/rate updates, visibility and dashboard |
| AI-assisted content | Optional local Ollama for Vietnamese shopping explanations and captions; deterministic fallback |
| Marketing workflow | Caption generation, 15-second portrait MP4 export, approval and scheduling |
| Analytics | Click counts, estimated commission per order, approved commission ledger and adjustments |
| Persistence | SQLite storage, duplicate reconciliation-reference prevention, state validation |
| Automation | Scheduled manual posting or a configurable HTTPS webhook; no direct commerce-platform API integration |

The original demo video is included as `SP-SellBot-Demo.mp4`. The app is not a checkout or payment processor. Product prices and commissions require verification against the affiliate platform.

## Architecture

```mermaid
flowchart LR
    C[Customer browser] --> S[Node.js HTTP API]
    A[Admin browser] --> S
    S --> DB[(SQLite)]
    S --> R[Keyword and budget ranker]
    R --> O[Optional Ollama]
    S --> F[FFmpeg video renderer]
    S --> Q[Scheduled job processor]
    Q --> M[Manual posting]
    Q --> W[Optional HTTPS webhook]
    C --> P[External affiliate destination]
```

### Technology stack

- **Frontend:** HTML, CSS, JavaScript; responsive pages and web app manifest.
- **Backend:** Node.js 24, native HTTP server and native SQLite module.
- **AI:** optional Ollama model, with catalog-grounded prompt and fallback; rule-based search is always available.
- **Data:** products, earnings and jobs; prepared SQL statements.
- **Media:** FFmpeg (drawtext, H.264 encoder, DejaVu Sans).
- **Delivery:** Docker Compose and GitHub Actions test configuration.

## Quick start

Requirements: Node.js **24 or newer**. No npm package installation is required for the core application.

```bash
node --version
npm start
```

Windows users may double-click `START.bat`. Keep the server running:

- Customer storefront: <http://127.0.0.1:8080/>
- Admin dashboard: <http://127.0.0.1:8080/admin>

On local startup a random admin key is printed if none is configured. Copy it into the admin login. Test a query such as **chuột dưới 150k**. The default sample products cannot be purchased. Add your own verified HTTPS affiliate links in the admin panel.

For a persistent configuration, copy `.env.example` to `.env`, generate a strong key and insert it into the file:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node --env-file=.env server.mjs
```

Do not commit the actual `.env` or any customer/transaction data.

### Configuration

| Variable | Default / purpose |
|---|---|
| HOST | `127.0.0.1`; bind publicly only behind a protected reverse proxy |
| PORT | `8080` |
| DB | `shop.db`; SQLite database path |
| ADMIN_KEY | generated locally if absent; use a unique secret (32+ chars recommended) for deployment |
| MODEL | empty disables Ollama |
| OLLAMA_URL | `http://127.0.0.1:11434` |
| SP_WEBHOOK | optional trusted HTTPS endpoint; disabled by default |
| SP_TOKEN | optional webhook bearer token |

### Optional Ollama

Install and run Ollama, then download a model:

```bash
ollama pull qwen2.5:1.5b
```

Set `MODEL=qwen2.5:1.5b` in `.env` and start with `node --env-file=.env server.mjs`. The assistant displays AI or filter mode. Recommendations are ranked from actual catalog records; generated text can still be inaccurate and must be reviewed. No model or AI subscription is required for rule-based operation.

### Video export

Install FFmpeg with `drawtext`, `libx264`, and DejaVu Sans. Ensure `ffmpeg` and `ffprobe` are on PATH. In Admin → Nội dung, select a product, then click **Xuất MP4 dọc**. Output is a silent 720×1280 text video (15 seconds). Review it before publishing; images and audio are not embedded.

### Docker Compose (optional)

Set ADMIN_KEY in `.env`, then:

```bash
docker compose up -d --build
docker compose exec ai ollama pull qwen2.5:1.5b
docker compose logs -f shop
```

The Compose configuration runs the AI service and uses a persistent database volume. To use rule-based mode without Ollama, set `MODEL=` in the shop environment in Compose. The host port binds to localhost. Stop with `docker compose down`; **do not use -v** if data must be retained. Docker execution was not verified in the current environment.

## API reference

All POST payloads are JSON. Admin endpoints require `Authorization: Bearer <ADMIN_KEY>`.

| Method | Path | Purpose |
|---|---|---|
| GET | / | storefront |
| GET | /admin | admin page |
| GET | /products | active catalog or sample products |
| POST | /ask | `q`: query; returns picks, reply and AI flag |
| POST | /go | `id`: active product; returns link and increments click |
| POST | /manage | admin state snapshot |
| POST | /add | name, price (VND), details, HTTPS url, optional image, rate, channel |
| POST | /offer | id, price, rate; update and cancel pending posts |
| POST | /toggle | id; hide/unhide |
| POST | /draft | id; generate caption |
| POST | /video | id; return MP4 |
| POST | /schedule | id, caption, due (Unix milliseconds) |
| POST | /cancel | job id |
| POST | /done | job id; manual completion |
| POST | /earn | id, ref (unique), amount (VND, nonzero signed integer) |

Example customer request:

```bash
curl -X POST http://127.0.0.1:8080/ask \
  -H "Content-Type: application/json" \
  -d '{"q":"tai nghe dưới 400k"}'
```

## Data model

```mermaid
erDiagram
    PRODUCTS ||--o{ JOBS : schedules
    PRODUCTS ||--o{ EARNINGS : reconciles
    PRODUCTS {
      integer id PK
      text name
      integer price
      text url
      integer clicks
      integer active
      real rate
      text channel
    }
    JOBS {
      integer id PK
      integer pid
      text caption
      integer due
      text state
      text channel
    }
    EARNINGS {
      text ref PK
      integer pid
      integer amount
      text created
    }
```

Relations are enforced by application logic; database-level foreign key constraints are not implemented. The database is not included in the release. Back up the existing DB with the server stopped before upgrading.

## Scheduling and affiliate operation

Approve captions and set a local device time. The server checks due jobs every 15 seconds. Without a webhook, due items become ready for manual posting. Confirm actual posting yourself. The webhook sends approved caption, product data and link, with an idempotency key; a 2xx means the receiver accepted the request, not that a platform published it. Failed/uncertain deliveries require review, and are not automatically retried.

Register with your chosen affiliate program and verify allowed traffic sources and redirects. The app does not scrape market data, generate valid platform-tracked links, create orders, sync partner sales, pay commissions or guarantee attribution. Every click (including repeated clicks) is counted, not unique visitors. Enter only platform-approved commission amounts, using distinct references and negative adjustment rows as needed.

## Testing

```bash
npm test
npm run test:legacy
```

Local API verification: **25 passed / 25**, including actual video encoding and mocked Ollama success/failure. The tests isolate temporary databases and do not call live partner services. See [verification report](docs/TEST-REPORT.md).

For browser test screenshots, install Python 3.10+ and Chromium through Playwright:

```bash
python -m pip install -r tests/requirements.txt
python -m playwright install chromium
python tests/ui_test.py .
```

The harness creates `SellBot_UI_results_*/` with PNG screenshots, JSON and server logs. The GitHub Actions workflow runs API and browser suites and uploads the UI artifacts when available. Browser execution was blocked in the local development environment; results must be checked before claiming visual verification.

## Project structure

```text
sp-sellbot/
├── index.html              # Customer interface
├── admin.html              # Dashboard and admin workflows
├── server.mjs              # API, search, validation and data access
├── automation.mjs          # Scheduling and video generation
├── package.json            # Start and test scripts
├── check.mjs               # Original smoke/regression test
├── tests/                  # API and Playwright test suites
├── docs/TEST-REPORT.md      # Executed verification and limitations
├── .github/workflows/ci.yml
├── Dockerfile
├── compose.yaml
├── .env.example
└── START.bat
```

## Deployment and security

This is a portfolio MVP, not a production-certified commerce system. The default server binds to localhost. For deployment, use HTTPS with a trusted reverse proxy, protect all admin routes with an additional access layer, use a strong secret, configure IP-aware rate limits and monitoring, and keep the database and Ollama port private. Review affiliate program rules, privacy requirements and operational security before public use. Do not store personal customer details or secrets in the ledger.

## Roadmap

- Visual browser validation on actual devices and accessibility review.
- Real model quality evaluations, improved relevance and conversations.
- Platform-approved integration and independent attribution validation.
- Production authentication, per-IP rate limits, database migrations, monitoring and load testing.

## License

No open-source license has been selected. Contact the project owner before reuse or redistribution.
