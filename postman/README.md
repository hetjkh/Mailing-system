# Postman import

## Files

- `Email-Gateway.postman_collection.json` — all Node HTTP APIs and dashboard test flows
- `Email-Gateway-Local.postman_environment.json` — local URLs and demo credentials
- `data/` — CSV/JSONL campaign samples
- `verify-routes.mjs` — optional live check of every HTTP route

## Start the apps

```bash
npm start
npm run dashboard
```

- API: `http://127.0.0.1:3000`
- Dashboard: `http://127.0.0.1:3001`

## Import into Postman

1. Postman → **Import**
2. Drop both JSON files
3. Select environment **Email Gateway Local**
4. Run folder **00 Setup** first
5. Then run send, templates, bulk, traffic types, query API, DLR, tracking, webhooks, admin

## Demo data

| Variable | Value |
| --- | --- |
| `baseUrl` | `http://127.0.0.1:3000` |
| `dashboardUrl` | `http://127.0.0.1:3001` |
| `userName` / `password` | `demo` / `demo-pass` |
| `apiKey` | `demo-key` |
| `adminKey` | `dev-admin-key` |
| `fromEmail` / `replyTo` | `alerts@example.com` |
| `recipient` | `user@example.com` |

## Node HTTP routes

| Method | Path | Dashboard tab |
| --- | --- | --- |
| GET | `/health` | Overview |
| POST | `/sendEmail` | Send / Content |
| GET/POST | `/email` | Ingress |
| POST | `/getDlr` | Delivery |
| GET | `/t/o/:token` | Tracking |
| GET | `/t/c/:token` | Tracking |
| GET/POST | `/t/u/:token` | Tracking |
| POST/GET | `/demo/webhook` | Webhooks |
| POST/GET | `/admin/tenants` | Tenants |
| GET/PATCH | `/admin/tenants/:id` | Tenants / Ingress |
| PUT | `/admin/tenants/:id/ips` | Tenants |
| POST | `/admin/tenants/:id/from-addresses` | Tenants |
| POST | `/admin/tenants/:id/reply-to` | Tenants |
| POST | `/admin/tenants/:id/credits` | Tenants |
| POST/GET | `/admin/tenants/:id/templates` | Content |
| PUT | `/admin/tenants/:id/footer` | Content |
| GET | `/admin/credit-units` | Content |
| GET | `/admin/messages` | Delivery |
| GET | `/admin/messages/:messageId` | Tracking |
| GET | `/admin/messages/:messageId/events` | Tracking |
| PUT | `/admin/tenants/:id/webhook` | Webhooks |
| POST | `/admin/tenants/:id/suppression` | Tenants |
| POST/GET | `/admin/tenants/:id/consent` | Ingress |
| POST | `/admin/tenants/:id/batches` | Ingress |
| GET | `/admin/batches` | Ingress |

## Collection folders

1. **00 Setup** — health, tenant id, bulk recipient limit
2. **01 Single send** — HTML, text, footer, auth modes, attachments
3. **02 Templates** — WELCOME, no-placeholder, grouped OTP, template + file
4. **03 Bulk email** — Multiple recipients, CSV, JSONL, template CSV
5. **04 Traffic types** — pure / semi / promotional + consent
6. **05 Query-string and form send**
7. **06 Delivery reports**
8. **07 Tracking**
9. **08 Webhooks**
10. **09 Admin tenants**
11. **10 Negative tests**

## Not HTTP (cannot send from Postman)

- SMTP ingress: port `2525`, AUTH `demo` / `demo-pass`
- SFTP/CSV drop: put `demo__campaign.csv` in `data/sftp/inbox`

`POST /sendEmail` and `POST /getDlr` return HTTP 200 even when the API rejects the request. Read `requestStatus` and `statusCode`.
