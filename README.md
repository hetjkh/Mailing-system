# Mailing-system

INBOXED-style email gateway with JSON/query APIs, SMTP/SFTP/FTP ingress, tracking, webhooks, analytics, and a customer panel.

## Run

```bash
npm start
npm run dashboard
```

- HTTP API: `http://127.0.0.1:3000`
- HTTPS API: `https://127.0.0.1:3443` (local self-signed certificate)
- Dashboard (admin): `http://127.0.0.1:3001`
- Client dashboard: `http://127.0.0.1:3001/client`
- SMTP ingress: `2525` with AUTH and STARTTLS
- SFTP ingress: `2222`
- FTP ingress: `2121`

Demo tenant: `demo` / `demo-pass` / `demo-key`. Admin key: `dev-admin-key`.

Campaign files dropped over SFTP or FTP should be named like `demo__campaign.csv`. Rows may include `attachment_name` and `attachment_data`. Batches stream from disk and accept up to 10 million rows.
