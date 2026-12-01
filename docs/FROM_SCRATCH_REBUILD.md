# From-Scratch Rebuild — EA-SYS Production Box

> **Purpose:** rebuild the entire production server from nothing (a brand-new EC2 instance — same region or a replacement region) to a fully operating EA-SYS: web blue/green + worker + MediaMTX + nginx/TLS + backups + protection + observability.
>
> **How this doc works:** it is an *ordered checklist that mostly cross-links* the existing, proven pieces — and fills the five gaps no other doc covered (swap, IAM role, full crontab, nginx snapshot-vs-template, SG ports). The closest executable artifact is **`infra/dr/user-data.sh`** (the Singapore break-glass bootstrap, proven by the monthly DR drill) — Phase 2 leans on it.
>
> **Live-state snapshots below were captured read-only from the production box on July 13, 2026.** Re-verify anything marked 📸 before trusting it years later.
>
> Related: `deploy/SERVER_SETUP.md` (blue-green wiring only — Phase 4 here), `docs/MUMBAI_SETUP.md` (the 2026 region-migration guide; partially stale — see §Known drift), `infra/dr/README.md` (backup/restore deep runbook), `docs/AWS_OPERATIONS.md` (daily-ops inventory).

---

## Phase 0 — What you're rebuilding (inventory 📸)

| Item | Value |
|---|---|
| AWS account | `803726282629` |
| Region | `ap-south-1` (Mumbai) |
| Instance | `t3.large`, Ubuntu **24.04 (Noble)**, **48 GB** gp3 root, Elastic IP |
| Current instance id | `i-0b51ab1213d084640` |
| IAM instance profile | `ea-sys-mumbai-ec2-role` (§1.1) |
| Security group | `launch-wizard-1` (`sg-01da66338a3c4ce46`) — ports §1.2 |
| Domain | `events.meetingmindsgroup.com` → A record to the Elastic IP (no CDN/proxy — deliberate, see AWS_OPERATIONS §4) |
| Database | Supabase Postgres (external — survives the box; `DATABASE_URL`/`DIRECT_URL` in `.env`) |
| Email | SES `ap-south-1`, sender `meetingmindsexperts.com`, creds via instance role (no keys in `.env`) |
| Email delivery reports | SES configuration set `my-first-configuration-set` publishes bounces, complaints and deliveries to an SNS topic, which is subscribed (HTTPS, raw delivery off) to `/api/webhooks/ses`. The restored `.env` carries `SES_EVENTS_TOPIC_ARN`. The topic and its subscription live in AWS, not on the box, so a rebuilt box inherits them; a new DOMAIN needs a new subscription. Steps: [runbook-ses.md](runbook-ses.md), "Bounce and delivery reports". |
| Images | ECR `803726282629.dkr.ecr.ap-south-1.amazonaws.com/ea-sys` (`:<git-sha>` web, `:worker-<sha>` worker) |
| DR bucket | `s3://ea-sys-dr-singapore` (`ap-southeast-1`) — `.env` snapshots, uploads mirror, pg dumps |
| Containers | `ea-sys-blue`/`ea-sys-green` (web), `ea-sys-worker`, `ea-sys-mediamtx` — all from `docker-compose.prod.yml` |

**What does NOT need rebuilding** (lives off-box): the database, SES identities, ECR images, the DR bucket, DNS zone, GitHub repo + Actions. The box is deliberately cattle; the runbook below re-attaches it to all of those.

---

## Phase 1 — AWS side (before launching anything)

### 1.1 IAM role — `ea-sys-mumbai-ec2-role` 📸

Everything on the box silently depends on this role: ECR pulls in `deploy.sh`, all three backup crons, SES sending, SSM access, CloudWatch shipping. Create role (EC2 trust) + instance profile of the same name, then:

**Attached managed policies:**
- `arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy`
- `arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore`

**Inline policy `DRBackupToSingapore`:**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "DRBucketReadWrite", "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::ea-sys-dr-singapore", "arn:aws:s3:::ea-sys-dr-singapore/*"] },
    { "Sid": "DRKMSEncryptDecrypt", "Effect": "Allow",
      "Action": ["kms:GenerateDataKey", "kms:Encrypt", "kms:Decrypt"],
      "Resource": "arn:aws:kms:ap-southeast-1:803726282629:key/8aa94a9b-deee-453a-a4ee-4e0f54c749de" },
    { "Sid": "SESForBackupAlerts", "Effect": "Allow",
      "Action": ["ses:SendEmail", "ses:SendRawEmail"], "Resource": "*",
      "Condition": { "StringEquals": { "ses:FromAddress": "alerts@meetingmindsexperts.com" } } }
  ]
}
```

**Inline policy `EaSysSesSend`:**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "EaSysSesSend", "Effect": "Allow",
      "Action": ["ses:SendEmail", "ses:SendRawEmail"],
      "Resource": [
        "arn:aws:ses:ap-south-1:803726282629:identity/meetingmindsexperts.com",
        "arn:aws:ses:ap-south-1:803726282629:configuration-set/my-first-configuration-set"
      ] }
  ]
}
```

**Inline policy `UploadsS3Storage`** (added 2026-09-07; without it every photo is AccessDenied, because uploads live in S3 since MAINT-002; re-read from the live role on 2026-11-19, which also carries `s3:GetObjectTagging`, missing from this copy until then):
```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "UploadsObjects", "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject", "s3:GetObjectTagging"],
      "Resource": "arn:aws:s3:::ea-sys-uploads/*" },
    { "Sid": "UploadsList", "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::ea-sys-uploads" },
    { "Sid": "UploadsKms", "Effect": "Allow",
      "Action": ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey", "kms:DescribeKey"],
      "Resource": "arn:aws:kms:ap-south-1:803726282629:key/3371fc94-b72a-486e-8b57-bcff57474783" }
  ]
}
```

**Inline policy `UploadsS3PresentationVersions`** (added 2026-11-19, for speaker presentation uploads, docs/SPEAKER_PRESENTATIONS_PLAN.md; without it a presentation is uploaded and then fails its check, because the app reads and serves the exact version it checked):
```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "ReadCheckedPresentationVersion", "Effect": "Allow",
      "Action": ["s3:GetObjectVersion"],
      "Resource": "arn:aws:s3:::ea-sys-uploads/presentations/*" }
  ]
}
```

The same feature needs one property of the **bucket**, which a rebuilt box inherits but a rebuilt bucket does not: a CORS rule on `ea-sys-uploads` allowing `POST` from `https://events.meetingmindsgroup.com` (any header, `ETag` exposed), since the browser uploads straight to it. The bucket must also keep versioning on. And the box's `.env` carries `SPEAKER_PRESENTATIONS_ENABLED=true`.

**Inline policy `ecr-pull`:**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "EcrAuth", "Effect": "Allow", "Action": "ecr:GetAuthorizationToken", "Resource": "*" },
    { "Sid": "EcrPull", "Effect": "Allow",
      "Action": ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"],
      "Resource": "arn:aws:ecr:ap-south-1:803726282629:repository/ea-sys" }
  ]
}
```

### 1.2 Security group 📸

| Port | Protocol | Source | Why |
|---|---|---|---|
| 80 | tcp | 0.0.0.0/0 | HTTP → certbot challenges + redirect |
| 443 | tcp | 0.0.0.0/0 | HTTPS |
| **1935** | tcp | 0.0.0.0/0 | **RTMP ingest for MediaMTX live streaming** — the port every older doc forgets |
| 22 | tcp | 0.0.0.0/0 | SSH (GitHub Actions deploy; fail2ban `sshd` jail mitigates). Hardening option: restrict to office IP + use SSM instead — but note the Actions deploy currently needs 22 open to shared runner IPs |

Ports **3000/3001/3099/8888** stay unpublished/localhost-only (nginx proxies; worker health is internal).

### 1.3 Launch

t3.large, Ubuntu 24.04 LTS, 48 GB gp3, the §1.1 instance profile, the §1.2 SG, allocate + associate an **Elastic IP**. Don't point DNS yet (Phase 4 decides when).

---

## Phase 2 — Box bootstrap (packages + THE swap gap)

**Base:** follow `infra/dr/user-data.sh` §1–§2 verbatim — it is the maintained, drill-proven sequence: `apt` base packages (`ca-certificates curl gnupg git nginx jq unzip unattended-upgrades`), **AWS CLI v2 via the official installer** (apt's `awscli` package does not exist on Noble — known gotcha), Docker CE + compose plugin from Docker's repo, `usermod -aG docker ubuntu`.

**Then the step NO other doc has — create swap (the INC-001 fix):**

```bash
# The box froze during an on-box docker build because it was swapless (INC-001).
# deploy.sh still has an on-box-build fallback when ECR is unreachable, so a
# rebuilt box WITHOUT swap regresses to the exact freeze configuration.
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab   # 📸 matches live fstab
swapon --show   # expect: /swapfile file 4G
```

Two packages that other scripts install lazily — do them now so nothing surprises you later: `postgresql-client-17` needs the **PGDG repo** on Noble (`scripts/dr-pg-dump.sh` auto-installs on first run, but see `infra/dr/README.md` §6 to do it explicitly), and `acl` (`infra/cloudwatch/setup.sh` handles it).

---

## Phase 3 — App checkout + secrets + data

Follow `infra/dr/user-data.sh` §3–§5b, which does exactly this:

1. **`.env`** — pull the newest snapshot: `aws s3 cp s3://ea-sys-dr-singapore/env/<latest>.env /home/ubuntu/ea-sys/.env --region ap-southeast-1` (list with `aws s3 ls s3://ea-sys-dr-singapore/env/`). `chmod 600`, owner `ubuntu`. **Then add `PII_ENCRYPTION_KEY` by hand**: the snapshot leaves it out on purpose. It is in AWS Parameter Store (`/ea-sys/pii-encryption-key`, ap-southeast-1) and the password manager; without it passport numbers and bank details show `[cannot be read]` and new ones are stored plain (docs/SPEAKER_REIMBURSEMENT.md §10).
2. **Repo** — clone `meetingmindsexperts/ea-sys` (branch `main`) using the `GITHUB_DR_TOKEN` that lives inside that `.env` (fine-grained PAT, Contents:read).
3. **Dirs** — `mkdir -p public/uploads logs` (both are compose volume mounts).
4. **Uploads** — **nothing to restore since 2026-09-07 (MAINT-002).** The files live in `s3://ea-sys-uploads` and the restored `.env` carries `STORAGE_PROVIDER=s3` + `S3_UPLOADS_BUCKET` + `S3_UPLOADS_REGION`; the box serves them on first boot through the role's `UploadsS3Storage` policy (1.1). The `public/uploads` mount can stay empty. Only if you must run on `STORAGE_PROVIDER=local` (Mumbai S3 unreachable): `sudo aws s3 sync s3://ea-sys-dr-singapore/uploads/ public/uploads/ --region ap-southeast-1` (mirror is hourly from the bucket; ≤60 min stale). Region moves: [REGION_MOVE.md](REGION_MOVE.md).
5. If restoring after a DB loss too: `infra/dr/README.md` §Surgical recovery / the cold-standby runbooks (`COLD_STANDBY_RDS.md` / `COLD_STANDBY_SUPABASE.md`).

`.env` sanity check before first boot: `DATABASE_URL`/`DIRECT_URL` include the pool params (`connection_limit=10&pool_timeout=15`), `NEXTAUTH_URL`/`NEXT_PUBLIC_APP_URL` point at the prod domain, `CRON_SECRET` present.

---

## Phase 4 — nginx + TLS + blue-green wiring

1. **Install the site config:** copy **`deploy/nginx.conf`** → `/etc/nginx/sites-available/ea-sys` (symlink into `sites-enabled`, remove `default`). Since 24 Sep 2026 this is the one nginx file in the repo: a copy of the live box file (verified identical that day; `npm run nginx:drift` re-checks). The old template and `nginx.live-snapshot.conf` are gone, see `deploy/NGINX.md`. It already contains the rate-limit zones, the `/stream/` MediaMTX proxy, and `X-Real-IP` wiring that `getClientIp()` trusts.
2. **Blue-green wiring:** run `deploy/SERVER_SETUP.md` steps 1, 2 and 5 — the nginx sudoers for `ubuntu`, the initial `ea-sys-upstream.conf` (blue :3000), and `echo blue > /home/ubuntu/.active-slot`. (Skip its step 4 — that was a one-time 2026 migration.)
3. **TLS bootstrap:** on a fresh box there's no cert yet — use the self-signed stub sequence from `infra/dr/user-data.sh` §5 (openssl self-signed into the letsencrypt live path + certbot snippet stubs) so `nginx -t` passes immediately.
4. **Real cert (after DNS):** point the A record at the Elastic IP, wait for propagation, then `sudo certbot --nginx -d events.meetingmindsgroup.com --non-interactive --agree-tos -m <admin email>`. Certbot installs its own renewal timer.
5. After any certbot run, run **`npm run nginx:drift`** (read-only). On drift, copy the box's change into `deploy/nginx.conf` and commit (the box is where changes happen; the repo file is the recovery copy).

---

## Phase 5 — First deploy

```bash
cd /home/ubuntu/ea-sys
bash scripts/deploy.sh        # pulls :latest web + worker from ECR, health-checks, switches nginx
```

Notes: an unparameterized run uses the moving `:latest`/`:worker-latest` tags; to pin, `IMAGE_TAG=<full-git-sha> bash scripts/deploy.sh` (see `docs/ROLLBACK.md`). If ECR is unreachable it falls back to building on-box — which is why Phase 2's swap is non-negotiable. `deploy.sh` also applies pending Prisma migrations (additive-only policy).

Verify: `curl -s localhost:3000/api/health` (or :3001 per slot), `curl -s https://events.meetingmindsgroup.com/health`, `curl -s https://events.meetingmindsgroup.com/worker/health` (proxies the worker's internal :3099), `docker ps` shows blue-or-green + `ea-sys-worker` + `ea-sys-mediamtx` all healthy.

---

## Phase 6 — Crontab (the complete live set 📸)

`crontab -e` as **ubuntu**. This is the full active crontab as of July 13, 2026 (the `[worker-cutover 2026-06-09]`-commented legacy `/api/cron/*` lines are intentionally dead — the worker container is the sole runner; keep or drop the comments, never re-enable without reading `docs/WORKER_EXTRACTION_PLAN.md`):

```cron
CRON_SECRET=<value from .env>

# Nightly .env backup to Singapore DR bucket (21:00 UTC = 02:30 IST)
0 21 * * * aws s3 cp /home/ubuntu/ea-sys/.env s3://ea-sys-dr-singapore/env/$(date -u +\%F).env --region ap-southeast-1 >> /home/ubuntu/cron-dr-backup.log 2>&1

# Hourly uploads mirror to Singapore DR bucket, sourced from the PRIMARY BUCKET
# since 2026-09-07 (MAINT-002): the app writes to S3 only, so a disk-sourced
# mirror would re-sync a frozen folder forever while its heartbeat kept beating.
# The trailing heartbeat write is LOAD-BEARING — the infra DR card reads
# heartbeats/uploads-mirror to know the sync ran (sync alone only writes when a
# file changed; without the heartbeat the card false-alarms on quiet days).
0 * * * * aws s3 sync s3://ea-sys-uploads/ s3://ea-sys-dr-singapore/uploads/ --source-region ap-south-1 --region ap-southeast-1 >> /home/ubuntu/cron-dr-uploads-sync.log 2>&1 && echo ok | aws s3 cp - s3://ea-sys-dr-singapore/heartbeats/uploads-mirror --region ap-southeast-1 >> /home/ubuntu/cron-dr-uploads-sync.log 2>&1

# Postgres dump to Singapore DR bucket — ≤1h RPO (hourly)
0 * * * * /home/ubuntu/ea-sys/scripts/dr-pg-dump.sh >> /home/ubuntu/cron-dr-db-backup.log 2>&1

# Weekly docker prune (Friday 03:00 UTC)
0 3 * * 5 /home/ubuntu/ea-sys/scripts/docker-prune.sh >> /home/ubuntu/cron-docker-prune.log 2>&1
```

All application-level jobs (cert-issue, scheduled-emails, webinar syncs, oauth-cleanup, invoice-reconciliation, log-archive, contacts sync) run inside `ea-sys-worker` via node-cron — nothing to configure; they start with the container.

---

## Phase 7 — Protection + observability

1. **fail2ban:** `sudo apt-get install -y fail2ban` (sshd jail comes enabled by default), then `bash infra/fail2ban/setup.sh` for the nginx 429 jail. 📸 Live jail values: `maxretry=100 findtime=120 bantime=1800 backend=auto logpath=/var/log/nginx/error.log`. Add the office egress IP to `ignoreip` (live currently has localhost only). Verify: `sudo fail2ban-client status nginx-rate-limit`.
2. **CloudWatch agent:** `bash infra/cloudwatch/setup.sh` — ships `logs/app.log` + `logs/error.log` to log groups `ea-sys/app` (30d) / `ea-sys/error` (90d). The §1.1 role already carries the policy. Verify entries appear in `ap-south-1` CloudWatch within minutes.
3. **Log rotation:** `bash infra/logrotate/setup.sh`, then switch `logrotate.timer` to hourly (the script prints the exact commands). **Do not skip this.** `src/lib/logger.ts` writes `app.log`/`error.log` with plain `pino.destination` — no size cap, no roll — so without a `/etc/logrotate.d/ea-sys` entry they grow forever. The original box ran without one until 2026-08-18, when an error loop took both files to 1.2 GB each in ten minutes and broke the `/logs` file reader. Note this is NOT the `log-archive` worker job, which bounds the `SystemLog` *table*, not the files. Verify: `sudo logrotate -d /etc/logrotate.d/ea-sys`.
4. **SSM:** should already work via the role (agent is stock on Ubuntu AMIs) — verify `aws ssm start-session --target <new-instance-id> --region ap-south-1` from your machine.

---

## Phase 8 — CI/CD reattachment

Update GitHub repo **Actions secrets** for the deploy workflow (host = new Elastic IP, plus the SSH key — see `docs/MUMBAI_SETUP.md` step 8 for the exact secret names) and put the deploy public key in `/home/ubuntu/.ssh/authorized_keys`. Then push a trivial commit to `main` and watch the workflow do a full build→ECR→SSH→`deploy.sh` round trip. If the SSH step times out with `dial tcp :22 i/o timeout`, that's the known fail2ban-vs-shared-runner flakiness — re-run the job.

---

## Phase 9 — Final verification checklist

- [ ] `https://events.meetingmindsgroup.com` serves with a valid Let's Encrypt cert
- [ ] `/api/health` + `/worker/health` both 200; `docker ps` shows web + worker + mediamtx healthy
- [ ] `/logs` dashboard shows fresh `worker:tick-end` lines at expected cadences (search `worker:`)
- [ ] Log in, load an event, print a badge (exercises DB + uploads + PDF path)
- [ ] Send yourself a test email from Communications (exercises SES via the role)
- [ ] Force one of each backup: run the three cron commands by hand once, confirm objects land in `s3://ea-sys-dr-singapore/{env,uploads,db}/`
- [ ] `sudo fail2ban-client status` lists both jails; CloudWatch log groups receiving
- [ ] `/etc/logrotate.d/ea-sys` installed and `logrotate.timer` is hourly (`sudo logrotate -d /etc/logrotate.d/ea-sys` parses clean)
- [ ] A GitHub Actions deploy completes end-to-end (Phase 8)
- [ ] Run `scripts/dr-restore-drill.sh` once from the box — proves the new box can also *restore*
- [ ] Update `docs/AWS_OPERATIONS.md` inventory + this doc's Phase 0 table with the new instance id

---

## Known drift in the older docs (why this doc exists)

- `docs/MUMBAI_SETUP.md` says Ubuntu 22.04 / 30 GB / installs Node 20 on the host — live is **Noble 24.04 / 48 GB**, and no host Node is needed (everything runs in containers; migrations run via deploy.sh). It also predates the worker cutover, ECR pulls, swap, fail2ban's nginx jail, and CloudWatch.
- `deploy/SERVER_SETUP.md` is blue-green wiring only; its step 4 is a historical migration and its original timing table described the pre-ECR on-box-build era (corrected July 13, 2026).
- `deploy/nginx.conf` is **the** site config, identical to the live box file (see `deploy/NGINX.md`).
- `logs/archive/` (monthly SystemLog archives, MediaMTX's rotated logs, the webinar page-attendance archive) is copied nightly to `s3://ea-sys-dr-singapore/logs-archive/` since Nov 16, 2026 (crontab line in infra/dr/README.md §3). On a rebuilt box, restore it with `aws s3 sync s3://ea-sys-dr-singapore/logs-archive/ /home/ubuntu/ea-sys/logs/archive/ --region ap-southeast-1` and re-add the crontab line.
