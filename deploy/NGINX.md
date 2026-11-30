# nginx: one config, and how to change it

The production site config is **`deploy/nginx.conf`**. It is a byte-for-byte copy
of the live file on the box, `/etc/nginx/sites-available/ea-sys`, plus a header.
There is no other nginx file in this repo. Last verified identical: 30 Nov 2026.

## Who reads it

| Consumer | When |
|---|---|
| `deploy/setup.sh` | step 6, after Certbot has issued the certificate |
| `infra/dr/user-data.sh` | the Singapore DR bootstrap, after it stubs the certificate paths |
| `docs/FROM_SCRATCH_REBUILD.md` | Phase 4 of a from-scratch rebuild |

The running server never reads the repo. Nothing copies this file to the box on a
deploy: `scripts/deploy.sh` only rewrites `/etc/nginx/conf.d/ea-sys-upstream.conf`
(the blue/green port). So the repo file matters on the day a server is **built**,
and on that day it must be right.

## Changing nginx

The box is where changes happen, because Certbot rewrites the live file.

1. On the box, open `/etc/nginx/sites-available/ea-sys` and make the change.
2. `sudo nginx -t` then `sudo systemctl reload nginx`. A failed test changes nothing.
3. Locally, `npm run nginx:drift`. It is read-only (one SSM `cat`) and prints the
   difference between the box and `deploy/nginx.conf`.
4. Copy the change into `deploy/nginx.conf` and commit it.
5. `npm run nginx:drift` again: it should say identical.

Run the drift check after any Certbot run too. Exit codes: 0 identical, 1 drift,
2 could not check.

## History

- **30 Nov 2026: request timing.** A second access log, `/var/log/nginx/ea-sys-timing.log`,
  with one line per request and how long it took (`rt` whole request, `urt` the
  app's part). Nothing recorded this before, so a slow page could not be looked
  up afterwards. The stock `access.log` is unchanged: two `access_log` lines at
  the same level both apply. Files, video segments and the health check are
  left out, the query string is never written and a secret link's token is
  written as `<token>`. The CloudWatch agent ships it as `ea-sys/nginx-timing`
  (queries in `infra/cloudwatch/README.md`); the stock logrotate rule for
  `/var/log/nginx/*.log` rotates it. **This one went repo first**: the block was
  written here and put on the box by a one-off script (backup, `nginx -t`,
  restore on a refusal), deleted once `npm run nginx:drift` said identical the
  same day. The old live file is on the box at
  `/root/ea-sys-nginx-before-timing.20261130111209`. To undo: remove the block from
  "Request timing" to the `access_log` line, `nginx -t`, reload.
- **23 Nov 2026: HTTP/2 on, and the per-address limit raised from 100 to 300.**
  The site served HTTP/1.1, where a browser makes six requests at a time; a
  dashboard page needs about 30 script files and 8 to 10 API calls, and from a
  connection with a long round trip that queueing was most of the wait.
  `listen 443 ssl http2;` on the site block (the catch-all block is unchanged).
  The two changes go together: under HTTP/2 nginx counts **every request in
  flight** towards `limit_conn`, not every connection, and one browser can have
  30 or more in flight where HTTP/1.1 allowed six. An office or a venue's Wi-Fi
  is one address, so 100 would have started answering 429 to real people. To
  see whether anyone hits it: `sudo grep -c "limiting connections" /var/log/nginx/error.log`.
  Clients that only speak HTTP/1.1 (webhooks, older tools) are unaffected: the
  protocol is agreed per connection. The app behind nginx is still spoken to
  over HTTP/1.1. Webinar video is not affected either way: viewers get it from
  CloudFront. **On a rebuild with nginx 1.25.1 or newer** the spelling is a
  separate `http2 on;` line in the server block; the `listen ... http2` form
  still works there and logs a deprecation warning. To undo: remove the word
  `http2`, `nginx -t`, reload.
- **30 Sep 2026: response header buffers raised to 16k.** The session cookie
  carries a user's procurement permissions, and with a role of 12 permissions the
  `Set-Cookie` on `/api/auth/session` outgrew nginx's default 4k
  `proxy_buffer_size`. nginx logged "upstream sent too big header", answered with
  the maintenance JSON, and the sidebar lost the user's role (HR, Budgets, CRM and
  Invoices vanished while the pages still opened). `proxy_buffer_size 16k`,
  `proxy_buffers 8 16k`, `proxy_busy_buffers_size 32k` at server level. Write-up:
  INC-006 in `docs/INCIDENTS.md`. The lasting fix is keeping the permission list
  out of the cookie (ROADMAP).
- **30 Sep 2026: catch-all for :443.** A scanner reached the app through the bare
  IP (`https://3.108.247.193/...`, 93 refused API calls in 14 seconds), because the
  site block was the default server for :443. A `default_server` block with
  `ssl_reject_handshake on` now refuses any HTTPS connection that does not name
  the site, before a request is read. Port 80 already 404ed other hosts. Real
  traffic (browsers, Stripe, MCP clients, Certbot, the deploy smoke test) uses the
  domain name and is unaffected. Needs nginx 1.19.4+ (the box has 1.24).

## What is deliberately not in this file

- **The upstream** (`ea_sys_app`, blue :3000 or green :3001): `conf.d/ea-sys-upstream.conf`, written by `scripts/deploy.sh`.
- **`/etc/nginx/nginx.conf`**: the stock Ubuntu main config. It says `gzip on` with the default type list, which compresses **HTML only**.
- **Certbot's snippets** (`options-ssl-nginx.conf`, `ssl-dhparams.pem`) and the certificate itself.
- **The maintenance page files** at `/var/www/maintenance`: installed separately, see `deploy/maintenance/README.md`.

## Compression

**nginx owns compression** since 24 Sep 2026: the block below is live on the box
and in `deploy/nginx.conf`, and `next.config.ts` sets `compress: false` so the
Node process no longer gzips on its request event loop. The two go together. If
the block is ever removed from nginx, set `compress` back first, or production
serves pages uncompressed (the login page would go from about 460 KB to 1.7 MB).

The block, in the HTTPS `server { ... }` block directly below
`limit_conn ea_conn 100;`:

```nginx
gzip               on;
gzip_vary          on;
gzip_proxied       any;
gzip_comp_level    5;
gzip_min_length    1024;
gzip_types         text/plain text/css text/csv text/xml text/javascript text/x-component
                   application/javascript application/json application/manifest+json
                   application/xml image/svg+xml;
```

Why these settings:

- **Server context, not the top of the file.** The site file is included inside the
  `http { }` block that already says `gzip on`, and repeating it at that level fails
  `nginx -t` as a duplicate.
- **`text/x-component` is on the list**: it is the React Server Components payload
  every in-app navigation fetches. The old template's list missed it.
- **`text/event-stream` is deliberately off it**: the help chat streams it, and
  compression would buffer the stream. `/api/mcp` turns gzip off explicitly for the
  same reason.

## History

- **24 Sep 2026.** The repo held two nginx files: `deploy/nginx.conf`, an old
  template that had drifted from the box, and `deploy/nginx.live-snapshot.conf`,
  the real config. `deploy/setup.sh` and the DR bootstrap installed the template,
  so a rebuilt or failed-over server would have lacked the rate limits, the
  maintenance page and the MCP streaming settings, and carried a gzip block the
  live server never had. The live file was read from the box, found identical to
  the snapshot, and became `deploy/nginx.conf`; the snapshot was deleted and
  `npm run nginx:drift` added so the two cannot silently part again.
- **24 Sep 2026, later.** The gzip block went live on the box (by hand, backup
  at `ea-sys.bak-2026-09-24`), was copied here after `npm run nginx:drift`
  showed exactly those lines, and `compress: false` shipped in `next.config.ts`.
