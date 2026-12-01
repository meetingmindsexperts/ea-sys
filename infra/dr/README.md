# EA-SYS DR — Singapore break-glass box

Terraform module that provisions a replacement EA-SYS box in `ap-southeast-1`
when Mumbai is down. **No standing cost** — provision on demand, destroy after.

RTO target: **~10 minutes** from `terraform apply` to serving traffic.

## What's in here

| File | Purpose |
|---|---|
| `main.tf` | EC2 + EIP + SG + IAM in Singapore. SG allows 80/443 per `var.http_allow_cidrs` (default wide-open, matching Mumbai's direct-exposure posture), no port 22 (SSM for shell). |
| `user-data.sh` | First-boot bootstrap. Installs Docker, clones the repo, fetches `.env` from S3, runs `scripts/deploy.sh`. |
| `variables.tf` | `region`, `instance_type`, `git_ref`, `github_repo`, `dr_bucket_name`, `dr_kms_key_arn`. |
| `outputs.tf` | `public_ip`, `instance_id`, `ssm_session_command`. |

## Browsing the backups from the app (Sep 11, 2026)

`/admin/backups` (SUPER_ADMIN only) shows the last three days of this bucket:
a freshness strip for the three streams (the DR card's rows, so the hourly
`db/` dump's age is visible here), the files the `uploads/` mirror wrote in
that window (collapsed by default), and the `env/` snapshots. Uploads and env
are listed but never downloadable from the page (per-file recovery is the
runbook, and the env snapshots hold every secret). **Database dumps are not
listed or downloadable from the page** (they were, for one day on Sep 11,
2026; removed by owner decision: a dump is a PG17 custom archive that needs a
restore to read, and a restore is the runbook below, run by a person on a
scratch database, never a button). To read a dump, download it with
`aws s3 cp` and restore it into the local prod-copy container
(`scripts/db-restore-into-local.sh`, see docs/LOCAL_DEV_DATABASE.md). **Build
archive** on that page asks the `mirror-archive` worker job to zip the whole
`uploads/` mirror into `mirror-archives/` (a few minutes, ~165 MB in Sep 2026);
the finished zip is the ONE thing the page can presign (five minutes, an
EXPORT audit row with entityType `MirrorArchive` on the Activity page), kept
for seven days, then deleted by the same job.

## One-time setup (before first `terraform apply`)

You only need to do this once. Steps mirror §6a of the hardening plan.

### 1. Create the DR S3 bucket + KMS key in Singapore

```bash
# Customer-managed KMS key (do NOT reuse the Mumbai key)
aws kms create-key --region ap-southeast-1 \
  --description "EA-SYS DR bucket encryption" \
  --tags TagKey=Project,TagValue=ea-sys TagKey=Environment,TagValue=dr
# Note the KeyArn from output — pass as dr_kms_key_arn to Terraform.

# Bucket (name must be globally unique)
aws s3api create-bucket --bucket ea-sys-dr-singapore \
  --region ap-southeast-1 \
  --create-bucket-configuration LocationConstraint=ap-southeast-1

# Versioning + encryption + public-access block
aws s3api put-bucket-versioning --bucket ea-sys-dr-singapore \
  --versioning-configuration Status=Enabled

aws s3api put-bucket-encryption --bucket ea-sys-dr-singapore \
  --server-side-encryption-configuration '{
    "Rules":[{"ApplyServerSideEncryptionByDefault":{
      "SSEAlgorithm":"aws:kms",
      "KMSMasterKeyID":"<KEY_ARN_FROM_ABOVE>"
    }}]
  }'

aws s3api put-public-access-block --bucket ea-sys-dr-singapore \
  --public-access-block-configuration \
  "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"
```

### 2. Add `GITHUB_DR_TOKEN` to the Mumbai `.env`

The DR box clones the repo with this token on first boot. Create a
**fine-grained** GitHub PAT with `Contents: read` scoped to the
`meetingmindsexperts/ea-sys` repo only. **No other scopes.**

SSM into Mumbai and append to `.env`:

```bash
aws ssm start-session --target <mumbai-instance-id> --region ap-south-1
sudo -iu ubuntu
echo 'GITHUB_DR_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' >> /home/ubuntu/ea-sys/.env
```

Next `.env` cron run (02:30 IST) will ship it to Singapore.

### 3. Set up the Mumbai→Singapore backup crons

On the Mumbai box (`sudo -iu ubuntu`, then `crontab -e`):

```cron
# Daily .env snapshot to Singapore DR bucket (21:00 UTC = 02:30 IST).
# WITHOUT the key that encrypts passport numbers and bank details (Dec 1, 2026):
# it would sit in the same bucket as the database dumps it protects. A box
# restored from this snapshot shows "[cannot be read]" for those details until
# PII_ENCRYPTION_KEY is added to its .env by hand, from AWS Parameter Store
# (/ea-sys/pii-encryption-key, ap-southeast-1) or the password manager.
# docs/SPEAKER_REIMBURSEMENT.md section 10.
0 21 * * * grep -v '^PII_ENCRYPTION_KEY' /home/ubuntu/ea-sys/.env | aws s3 cp - s3://ea-sys-dr-singapore/env/$(date -u +\%F).env --region ap-southeast-1 >> /home/ubuntu/cron-dr-backup.log 2>&1

# Hourly uploads mirror to Singapore DR bucket, sourced from the primary
# bucket s3://ea-sys-uploads since 2026-09-07 (uploads moved off the disk,
# MAINT-002; a disk-sourced mirror would silently freeze after that).
# The trailing heartbeat write is LOAD-BEARING: `s3 sync` only writes objects
# when a file changed, so the infra DR card reads heartbeats/uploads-mirror
# to know the sync RAN (see §"Triage: Uploads mirror stale"). && = heartbeat
# only on a successful sync.
0 * * * * aws s3 sync s3://ea-sys-uploads/ s3://ea-sys-dr-singapore/uploads/ --source-region ap-south-1 --region ap-southeast-1 >> /home/ubuntu/cron-dr-uploads-sync.log 2>&1 && echo ok | aws s3 cp - s3://ea-sys-dr-singapore/heartbeats/uploads-mirror --region ap-southeast-1 >> /home/ubuntu/cron-dr-uploads-sync.log 2>&1

# Daily copy of logs/archive/ (21:30 UTC = 01:30 GST; installed Nov 16, 2026): the monthly
# SystemLog archives, MediaMTX's rotated logs and the webinar page-attendance archive
# (webinar-presence/, registration ids, no names). Never --delete: the box's copy may go, the
# bucket's stays (owner: archive, never delete logs).
30 21 * * * aws s3 sync /home/ubuntu/ea-sys/logs/archive/ s3://ea-sys-dr-singapore/logs-archive/ --region ap-southeast-1 >> /home/ubuntu/cron-dr-logs-archive.log 2>&1
```

All of them require the Mumbai EC2's IAM role (`ea-sys-mumbai-ec2-role`) to have
`s3:PutObject` on `arn:aws:s3:::ea-sys-dr-singapore/*` and
`kms:GenerateDataKey`/`kms:Encrypt` on the Singapore KMS key — attach the
inline policy `DRBackupToSingapore` to the role. The bucket-sourced mirror
additionally needs read on `ea-sys-uploads` + `kms:Decrypt` on its key, which
the role's `UploadsS3Storage` policy already grants.

RPO implications:
- `.env`: up to 24 hours of `.env` changes lost in a regional disaster. Acceptable (`.env` rarely changes). Run the command manually after adding a new secret if you need tighter.
- Uploads: up to 1 hour of user uploads lost in a regional disaster. Tighten the cron to `*/5 * * * *` (every 5 min) if that's too loose.

### 4. Create `terraform.tfvars`

Do NOT commit this file — it's in `.gitignore`.

```hcl
# infra/dr/terraform.tfvars
dr_kms_key_arn = "arn:aws:kms:ap-southeast-1:123456789012:key/..."
# All other vars have sensible defaults in variables.tf.
```

### 5. Smoke-test the read path (untested backups aren't backups)

After the first cron tick has populated the bucket, prove the Mumbai
IAM role can actually **read** from it — not just write. A bucket the
role can write but can't read is a dead-end during recovery, and the
problem only surfaces when you need it.

```bash
# On the Mumbai box:
sudo -u ubuntu aws s3 ls s3://ea-sys-dr-singapore/uploads/ \
  --region ap-southeast-1 --recursive | head -3

# Pull any one object back and confirm it round-trips:
KEY=$(sudo -u ubuntu aws s3 ls s3://ea-sys-dr-singapore/uploads/ \
  --region ap-southeast-1 --recursive \
  | awk '$3 > 0 {print $4; exit}')
sudo -u ubuntu aws s3 cp "s3://ea-sys-dr-singapore/$KEY" /tmp/dr-test \
  --region ap-southeast-1
file /tmp/dr-test    # expect: JPEG / PDF / PNG image data
rm /tmp/dr-test
```

If the `ls` or `cp` fails with `AccessDenied`, the `DRBackupToSingapore`
inline policy on `ea-sys-mumbai-ec2-role` is missing `s3:GetObject` and/
or `kms:Decrypt`. Add them — the [surgical recovery section](#surgical-recovery--mumbai-is-up-you-lost-specific-files)
below depends on this path working.

### 6. Set up the Postgres backup cron (≤1h RPO)

Closes the database-side DR gap. Without this, the only recovery option
for Supabase data loss is the Supabase platform's own backups (daily,
up to 24h old). With this, you have an independent twice-daily dump sitting
in your own bucket in your own region, restorable to any Postgres
anywhere — protects against Supabase-platform issues, not just Supabase
operator mistakes.

See [POSTGRES_BACKUP_PLAN.md](POSTGRES_BACKUP_PLAN.md) for the design
rationale; this section is the operator runbook.

#### 6.1 Install the Postgres client matching Supabase's server version

```bash
# On the Mumbai box. The script auto-installs on first run, but doing
# it explicitly here makes the version pinning visible.
sudo -iu ubuntu
sudo apt-get update -qq
sudo apt-get install -y postgresql-client-17   # match Supabase's PG version (verified 2026-06-03)
pg_dump --version    # expect: pg_dump (PostgreSQL) 17.x
```

If Supabase moves to PG 16+, bump both the apt package and the
`PG_VERSION` default in [scripts/dr-pg-dump.sh](../../scripts/dr-pg-dump.sh).

#### 6.2 Verify SES sender domain

Failure alerts go out via `alerts@meetingmindsexperts.com` to
`krishna@meetingmindsdubai.com`. The sender domain must be verified in
SES in `ap-south-1`.

```bash
aws ses get-identity-verification-attributes \
  --identities meetingmindsexperts.com \
  --region ap-south-1
# Expect: VerificationStatus: Success
```

If not verified, add the domain in the SES console (5 min, one TXT
record at the registrar).

#### 6.3 Widen the IAM policy + add SES permission

The existing `DRBackupToSingapore` inline policy on `ea-sys-mumbai-ec2-role`
needs two updates: (a) add `db/*` to the write Resource list, (b) add a
new statement allowing `ses:SendEmail` for the alerts sender. Full
policy JSON is in [POSTGRES_BACKUP_PLAN.md §3.4](POSTGRES_BACKUP_PLAN.md#34-iam-policy-update).

#### 6.4 Apply the lifecycle rules (`db/` and `mirror-archives/`)

`put-bucket-lifecycle-configuration` REPLACES every rule on the bucket, so
this command always carries all of them. Re-running an older one-rule copy
silently drops the others.

- `db-30-day-expiry`: the hourly Postgres dumps. Old (noncurrent) versions are
  kept **90 days** (raised from 7 on Nov 5, 2026): the box can overwrite a dump
  but not delete one, so with 7 days an attacker only had to overwrite every dump
  and wait a week for AWS to delete the good versions. See
  [RANSOMWARE_RESPONSE.md](../../docs/RANSOMWARE_RESPONSE.md) §6 #2.
- `mirror-archives-7-day-expiry` (Oct 8, 2026): the uploads-mirror zips built
  from /admin/backups. The worker only marks a row EXPIRED after 7 days; the
  file is deleted here, because the instance role has no delete right on this
  bucket (deliberately: a compromised server cannot erase backups). S3 runs
  expiry at the first midnight UTC past the age, so the page's link always
  goes before the file does.

```bash
aws s3api put-bucket-lifecycle-configuration \
  --bucket ea-sys-dr-singapore \
  --region ap-southeast-1 \
  --lifecycle-configuration '{
    "Rules": [
      {
        "ID": "db-30-day-expiry",
        "Status": "Enabled",
        "Filter": { "Prefix": "db/" },
        "Expiration": { "Days": 30 },
        "NoncurrentVersionExpiration": { "NoncurrentDays": 90 }
      },
      {
        "ID": "mirror-archives-7-day-expiry",
        "Status": "Enabled",
        "Filter": { "Prefix": "mirror-archives/" },
        "Expiration": { "Days": 7 },
        "NoncurrentVersionExpiration": { "NoncurrentDays": 1 }
      }
    ]
  }'
```

#### 6.5 Run the dump once manually + verify end-to-end

```bash
sudo -u ubuntu bash /home/ubuntu/ea-sys/scripts/dr-pg-dump.sh
# Watch the structured JSON log lines fly by — expect a final
# {"msg":"dr-pg-dump:ok ..."} line.

# Confirm the object landed in Singapore:
aws s3 ls s3://ea-sys-dr-singapore/db/ --recursive \
  --region ap-southeast-1 | tail -3

# Run the restore drill to prove the dump is actually restorable:
bash /home/ubuntu/ea-sys/scripts/dr-restore-drill.sh
# Expect: "✓ DR RESTORE DRILL PASSED" at the bottom.
```

#### 6.6 Install the cron line

```bash
sudo -u ubuntu crontab -e
# Append:
# Postgres dump to Singapore DR bucket — ≤1h RPO (hourly)
0 * * * * /home/ubuntu/ea-sys/scripts/dr-pg-dump.sh >> /home/ubuntu/cron-dr-db-backup.log 2>&1
```

**Timing** (as of 2026-06-30): `0 * * * *` UTC — every hour
during Dubai daytime (08:00–22:00 GST → 04:00–18:00 UTC) and (overnight),
so **≤1h RPO in the day** (24 dumps/day, ~1.2 MB each — negligible
load, all inside the S3 30-day retention). To change RPO, edit the cron hours;
the script is unchanged. (History: 24h once-daily → 12h `0 11,23` → this.)

#### 6.7 Verify the next two scheduled runs

```bash
# After 23:00 UTC tonight, a new dump should appear:
aws s3 ls s3://ea-sys-dr-singapore/db/ --recursive \
  --region ap-southeast-1 | tail -5

# Check the log file for any error lines:
sudo -u ubuntu tail -50 /home/ubuntu/cron-dr-db-backup.log
```

If a run silently failed, the SES email should have arrived in
`krishna@meetingmindsdubai.com` (check spam folder for the first one;
auto-whitelist after).

#### 6.8 Calendar entry — quarterly restore drill

15th of every quarter (Jul, Oct, Jan, Apr) run:
```bash
bash /home/ubuntu/ea-sys/scripts/dr-restore-drill.sh
```
Takes ~3-5 min. Either passes cleanly or surfaces drift between the
dump format and the restore process before a real disaster needs it.

## Monthly drill (15th of each month, 5 min)

Validates that the bootstrap still works before you actually need it.

```bash
cd infra/dr
terraform init    # first time only
terraform apply -auto-approve

# Wait ~7 min total (4 min provisioning + 3 min user-data). Tail the log:
aws ssm start-session --target $(terraform output -raw instance_id) --region ap-southeast-1
# Inside the session:
sudo tail -f /var/log/ea-sys-bootstrap.log
# Expect: [bootstrap] complete

# Validate the app is serving
curl -kI "https://$(terraform output -raw public_ip)/api/health"
# Expect: HTTP/2 200  + body says database: connected

# Tear down
terraform destroy -auto-approve
```

If the drill fails, **do not destroy** — debug first. This is exactly the
moment you want to find problems, not during a real outage.

## Surgical recovery — Mumbai is up, you lost specific files

For the small-blast-radius incidents that don't need a full failover:
someone `rm`'d the wrong directory, a deploy script clobbered `.env`, an
operator overwrote a cert background on the wrong template. Mumbai is
still serving traffic — you just need to pull specific objects back from
the bucket. Faster than terraform-applying the Singapore box.

All commands run on the Mumbai box (`aws ssm start-session --target
i-0b51ab1213d084640 --region ap-south-1`). All start with `sudo -u
ubuntu` so the IAM instance-role credentials are picked up regardless
of who you're logged in as.

### A. Lost the uploads directory (or part of it)

**Since 2026-09-07 the app does not serve from the disk** (uploads live in
`s3://ea-sys-uploads`, MAINT-002), so losing `public/uploads/` loses nothing
users see. This section now matters in two cases only: you are running on
`STORAGE_PROVIDER=local` (scenario B2 in [docs/REGION_MOVE.md](../docs/REGION_MOVE.md)),
or the primary bucket itself lost objects — versioning on that bucket is the
first place to look (section D applies to it too), the Singapore mirror is the
second.

The full mirror, newest-wins. Use `--dryrun` to preview before letting it
overwrite anything currently on disk.

```bash
sudo -u ubuntu aws s3 sync \
  s3://ea-sys-dr-singapore/uploads/ \
  /home/ubuntu/ea-sys/public/uploads/ \
  --region ap-southeast-1 \
  --exclude "*/.gitkeep" \
  --dryrun

# Drop --dryrun once the plan looks right.
```

**RPO**: up to 60 min back (one cron tick). Anything uploaded since the
last hour's sync is not in the bucket.

### B. Lost or corrupted `.env`

Daily snapshots are keyed by date (`env/2026-06-03.env`). Pull the most
recent and re-deploy so the containers re-read it.

```bash
# List recent snapshots, newest last:
sudo -u ubuntu aws s3 ls s3://ea-sys-dr-singapore/env/ \
  --region ap-southeast-1 | sort -k1,2 | tail -5

# Restore the latest:
LATEST=$(sudo -u ubuntu aws s3 ls s3://ea-sys-dr-singapore/env/ \
  --region ap-southeast-1 | sort -k1,2 | tail -1 | awk '{print $4}')
sudo -u ubuntu aws s3 cp \
  "s3://ea-sys-dr-singapore/env/$LATEST" \
  /home/ubuntu/ea-sys/.env \
  --region ap-southeast-1

# Re-deploy — docker compose only re-reads env_file on container create:
sudo -u ubuntu bash /home/ubuntu/ea-sys/scripts/deploy.sh
```

**RPO**: up to 24 hours. If you added a secret today and lost the file
before the 21:00 UTC snapshot, that secret is gone and has to be
re-added by hand (and the .env re-snapshotted manually with `aws s3 cp
.env s3://ea-sys-dr-singapore/env/$(date -u +%F).env --region
ap-southeast-1` to lock it in).

### C. Lost a specific object (one cert background, one photo, one .docx)

Cheaper than the full sync when you know exactly what's missing — and
safer, because it can't accidentally overwrite anything else.

```bash
# Locate it in the bucket (use the same path it had on disk):
sudo -u ubuntu aws s3 ls \
  s3://ea-sys-dr-singapore/uploads/certificates/{eventId}/ \
  --region ap-southeast-1 --recursive

# Pull just that one back:
sudo -u ubuntu aws s3 cp \
  s3://ea-sys-dr-singapore/uploads/certificates/{eventId}/{uuid}.pdf \
  /home/ubuntu/ea-sys/public/uploads/certificates/{eventId}/{uuid}.pdf \
  --region ap-southeast-1
```

Common paths:
- Cert backgrounds — `uploads/certificates/{eventId}/{uuid}.pdf`
- Issued cert PDFs — `uploads/certificates/issued/{runId}/{certId}.pdf`
- Speaker agreements — `uploads/agreements/{eventId}/{uuid}.docx`
- Attendee/speaker photos — `uploads/photos/{YYYY}/{MM}/{uuid}.jpg`
- Org media — `uploads/media/{YYYY}/{MM}/{uuid}.{ext}`

### D. Restore a previous version of a file (object overwritten today, want yesterday's)

The bucket has versioning enabled (§1 setup). Every overwrite keeps the
prior version retrievable by version-id — useful when an operator
uploaded the wrong cert background or a typo'd `.env` got snapshotted.

```bash
# List every version of the specific key, newest first:
sudo -u ubuntu aws s3api list-object-versions \
  --bucket ea-sys-dr-singapore \
  --prefix uploads/certificates/{eventId}/bg.pdf \
  --region ap-southeast-1 \
  --query 'Versions[].[VersionId,LastModified,Size]' \
  --output table

# Pick a VersionId from the table above and restore it as the current
# version (server-side copy — doesn't transit your laptop):
sudo -u ubuntu aws s3api copy-object \
  --bucket ea-sys-dr-singapore \
  --copy-source 'ea-sys-dr-singapore/uploads/certificates/{eventId}/bg.pdf?versionId=<OLD-VID>' \
  --key uploads/certificates/{eventId}/bg.pdf \
  --region ap-southeast-1

# Then sync that path back to Mumbai (see A or C above).
```

### E. Restore the database (or one table) from a `pg_dump`

> **Full DB-loss failover?** For the complete "Supabase is gone, stand the DB up
> elsewhere and point the app at it" runbooks, use the two cold-standby docs (each
> self-contained, follow top-to-bottom in an incident):
> - **[COLD_STANDBY_RDS.md](COLD_STANDBY_RDS.md)** — restore into AWS RDS PG17 (vendor independence; both URLs → `:5432`).
> - **[COLD_STANDBY_SUPABASE.md](COLD_STANDBY_SUPABASE.md)** — restore into a fresh Supabase project (lowest-friction URL swap).
>
> The steps below are for *surgical* DB recovery (one table / a quick local restore).

The twice-daily Postgres backup writes `*.dump` files to
`s3://ea-sys-dr-singapore/db/{YYYY}/{MM}/{DD-HH}-mumbai.dump`. Each
file is a `pg_dump -Fc --schema=public` (custom format, application
schema only) — compressed, restorable as a whole or one table at a
time, and portable to any vanilla PG 17 cluster (RDS, Crunchy, a new
Supabase project, the local Docker drill).

The dump intentionally excludes Supabase platform schemas (`auth`,
`storage`, `realtime`, `graphql_public`, `vault`, `pgsodium`,
`_realtime`, `extensions`) — EA-SYS uses none of those features
(NextAuth not Supabase Auth, `STORAGE_PROVIDER=local` not Supabase
Storage, no Realtime/GraphQL/Vault). Restoring to a new Supabase
project is still the recommended DR target: Supabase recreates the
platform schemas at project creation and our `public` dump layers on
top.

Two scenarios — full DB rebuild vs surgical row/table recovery:

#### Full DB rebuild (Supabase data loss, fresh target)

```bash
# 1. Locate the dump you want (newest by default):
aws s3 ls s3://ea-sys-dr-singapore/db/ --recursive --region ap-southeast-1 \
  | sort -k1,2 | tail -5

# 2. Pull it locally or to a scratch box:
LATEST=$(aws s3 ls s3://ea-sys-dr-singapore/db/ --recursive --region ap-southeast-1 \
  | sort -k1,2 | tail -1 | awk '{print $4}')
aws s3 cp "s3://ea-sys-dr-singapore/${LATEST}" /tmp/restore.dump --region ap-southeast-1

# 3. Restore into a NEW Supabase project (or any PG 17+ cluster):
PG_DSN="postgresql://postgres:PASSWORD@NEW-DB-HOST:5432/postgres"
pg_restore --no-owner --no-acl --jobs=4 -d "${PG_DSN}" /tmp/restore.dump

# 4. Update .env DATABASE_URL + DIRECT_URL on Mumbai box, redeploy:
sudo -u ubuntu vim /home/ubuntu/ea-sys/.env
sudo -u ubuntu bash /home/ubuntu/ea-sys/scripts/deploy.sh
```

**RPO**: ≤1h during Dubai daytime (08:00–22:00 GST), ≤1h overnight (the time
between the disaster and the last scheduled dump).

#### Surgical: restore just one table

```bash
# Same first two steps as above, then restore a specific table only.
# Useful when you accidentally dropped or corrupted one table and
# everything else is fine.
PG_DSN="postgresql://postgres:PASS@SCRATCH-HOST:5432/postgres"
pg_restore --no-owner --no-acl -t "Registration" -d "${PG_DSN}" /tmp/restore.dump
```

#### Surgical: extract specific rows without touching prod

When the disaster is "operator deleted 3 specific registrations" rather
than a whole-table loss, restore the dump to a scratch DB and SELECT
from it — then re-insert into prod via a small SQL patch.

```bash
# Stand up a scratch PG 17 in Docker (same as the restore drill does):
docker run --rm -d --name pg-scratch -e POSTGRES_PASSWORD=temp \
  -p 55432:5432 postgres:17
sleep 5

# Restore into it:
PGPASSWORD=temp pg_restore -h localhost -p 55432 -U postgres -d postgres \
  --no-owner --no-acl --jobs=4 /tmp/restore.dump

# Query for the rows you need:
PGPASSWORD=temp psql -h localhost -p 55432 -U postgres -d postgres \
  -c 'SELECT * FROM "Registration" WHERE id IN (...)'

# Generate INSERT statements and apply to prod manually.
docker stop pg-scratch
```

The `scripts/dr-restore-drill.sh` script exercises exactly this scratch-
DB flow each quarter to keep it warm — copy its approach when needed.

### What S3 does NOT cover

For honesty:

- **Uploads written between the last cron tick and the disaster** — up
  to 60 min of `public/uploads/` is not in the bucket yet. Tighten the
  cron to `*/5 * * * *` if that's too loose for your event flow.
- **`.env` changes made today before 21:00 UTC** — same idea, 24h RPO.
  Run `aws s3 cp .env s3://ea-sys-dr-singapore/env/$(date -u +%F).env
  --region ap-southeast-1` immediately after rotating a secret to
  tighten that RPO ad-hoc.
- **Postgres changes between the last scheduled dump and the disaster** —
  ≤1h (hourly) (`0 * * * *`).
  For tighter precision, add more cron entries (same script, no other changes) —
  or enable Supabase PITR (~$25-50/mo, seconds-precision rollback within 7d
  retention).
  Trade-off documented in [POSTGRES_BACKUP_PLAN.md §1](POSTGRES_BACKUP_PLAN.md#decisions-locked-in-2026-06-03).

## Promotion runbook (real outage, Mumbai down)

1. **Confirm Mumbai is really down.**
   - AWS Health Dashboard for `ap-south-1`.
   - `aws ssm start-session --target <mumbai-id> --region ap-south-1` times out or errors.

2. **Provision the DR box.**
   ```bash
   cd infra/dr
   terraform apply -auto-approve
   # Takes ~7 min.
   ```
   **Uploads since 2026-09-07 live in `s3://ea-sys-uploads` (Mumbai), and the
   restored `.env` says `STORAGE_PROVIDER=s3`.** The DR role's `uploads`
   statements in `main.tf` let the box read and write that bucket cross-region;
   that is the normal mode and needs no file copy. Only if ap-south-1 as a
   whole is unreachable, switch the box to the mirror on disk:
   ```bash
   sudo aws s3 sync s3://ea-sys-dr-singapore/uploads/ /home/ubuntu/ea-sys/public/uploads/ --region ap-southeast-1 --exclude "*/.gitkeep"
   sudo sed -i 's/^STORAGE_PROVIDER=s3/STORAGE_PROVIDER=local/' /home/ubuntu/ea-sys/.env
   bash scripts/deploy.sh
   ```
   Full reasoning and the other regional pieces (SES, ECR, alarms):
   [docs/REGION_MOVE.md](../docs/REGION_MOVE.md) scenario B.

   **Add the encryption key by hand.** The `.env` snapshot carries no
   `PII_ENCRYPTION_KEY` on purpose (it would sit beside the database dumps).
   Without it, staff see `[cannot be read]` for passport numbers and bank
   details, new ones are stored PLAIN, and the log says
   `secret-fields:switch-on-without-key`. Fetch it and add it before taking
   traffic, then deploy again:
   ```bash
   aws ssm get-parameter --name /ea-sys/pii-encryption-key --with-decryption --region ap-southeast-1 --query Parameter.Value --output text
   # add PII_ENCRYPTION_KEY=<that value> to /home/ubuntu/ea-sys/.env, then:
   bash scripts/deploy.sh
   ```
   (docs/SPEAKER_REIMBURSEMENT.md section 10.)

3. **Copy the new public IP.**
   ```bash
   terraform output public_ip
   ```

4. **Update DNS at the registrar.**
   - At your domain registrar (GoDaddy/etc.) → DNS → `events` A record → replace value with the new IP.
   - TTL is usually 1 hour; lower it to 60 seconds before a known-risky change for faster failover.
   - DNS points **directly** at the box's EIP (no CDN/proxy in front, matching prod).

5. **Verify traffic is serving.**
   ```bash
   curl -I https://events.meetingmindsgroup.com/api/health
   # Expect: 200, database: connected
   ```
   Confirm the new IP is resolving (`dig +short events.meetingmindsgroup.com`).

6. **Issue a proper TLS cert** (the bootstrap uses a self-signed cert for the
   break-glass window — browsers warn until this runs, so swap ASAP):
   ```bash
   aws ssm start-session --target $(terraform output -raw instance_id) --region ap-southeast-1
   sudo certbot --nginx -d events.meetingmindsgroup.com \
     --non-interactive --agree-tos -m <your-email>
   ```

7. **Monitor for 15 min.** Check `/api/health`, /logs viewer, Sentry.

## Post-incident: returning to Mumbai

1. Mumbai region is healthy again and your Mumbai box either recovered or
   was rebuilt from the Mumbai EBS snapshot.
2. **Uploads made during the outage.** If the DR box ran on
   `STORAGE_PROVIDER=s3` (the normal mode), they are already in
   `s3://ea-sys-uploads` and there is nothing to do. If it ran on `local`
   (ap-south-1 was unreachable), push them into the primary bucket **before**
   flipping DNS or destroying the box:
   ```bash
   # On the DR box (via SSM):
   aws s3 sync /home/ubuntu/ea-sys/public/uploads/ s3://ea-sys-uploads/ --region ap-south-1 --exclude "*/.gitkeep"
   ```
   Mumbai serves from that bucket, so no pull-down is needed there.
3. **Registrar DNS** → `events` A record → point back at the Mumbai EIP.
4. Verify: `curl -I https://events.meetingmindsgroup.com/api/health` returns
   200 with `database: connected`.
5. `cd infra/dr && terraform destroy -auto-approve` — kills the Singapore box.
   (Don't destroy before step 2, or fresh uploads written during the outage
   are gone.)

## Triage: "Uploads mirror — Xh ago" stale on the infra DR card

**Read this before assuming the mirror is broken — the first occurrence
(2026-07-17, "15.3h ago") was a false alarm.**

The infra dashboard's DR card (`fetchDr()` in
[src/lib/infra/aws-ops.ts](../../src/lib/infra/aws-ops.ts)) computes the
"Uploads mirror" age from the **LastModified of the newest object under
`uploads/` in the DR bucket**, stale after 3h. But the mirror is an hourly
`aws s3 sync`, which only writes to S3 when a local file actually **changed**.
So the metric really measures *"time since someone last uploaded/changed a
file"*, not *"time since the sync last ran"*. Any quiet stretch longer than
3 hours (nights, weekends, slow weeks) trips the alert while the cron is
perfectly healthy.

Triage in three read-only steps:

```bash
# 1. Newest objects actually in the bucket — does the age match the card?
aws s3api list-objects-v2 \
  --bucket ea-sys-dr-singapore --prefix uploads/ \
  --region ap-southeast-1 \
  --query 'sort_by(Contents,&LastModified)[-5:].{Key:Key,LastModified:LastModified}' \
  --output table

# 2. On the Mumbai box via SSM (read-only): is the cron alive, and did any
#    local file actually change since the newest S3 object?
aws ssm send-command --region ap-south-1 \
  --instance-ids i-0b51ab1213d084640 \
  --document-name AWS-RunShellScript \
  --parameters 'commands=[
    "crontab -l -u ubuntu | grep -n \"s3 sync\"",
    "grep -a \"s3 sync\" /var/log/syslog | tail -30",
    "find /home/ubuntu/ea-sys/public/uploads -type f -printf \"%T@ %p\\n\" | sort -n | tail -5",
    "sudo -u ubuntu aws s3 sync /home/ubuntu/ea-sys/public/uploads/ s3://ea-sys-dr-singapore/uploads/ --dryrun | head -5; echo exit=$?"
  ]' \
  --query 'Command.CommandId' --output text

# 3. Fetch the output (substitute the CommandId from step 2):
aws ssm get-command-invocation --region ap-south-1 \
  --instance-id i-0b51ab1213d084640 \
  --command-id <command-id> \
  --query '{Status:Status,Out:StandardOutputContent,Err:StandardErrorContent}' \
  --output json
```

How to read the result:

| Check | Healthy looks like | Broken looks like |
|---|---|---|
| `crontab -l` | hourly `aws s3 sync … uploads/` line present | line missing/commented |
| syslog `CRON` entries | one sync entry every hour, incl. the last hour | entries stop at some point |
| newest local file mtime | ≤ newest S3 object's LastModified | **newer** than newest S3 object |
| `s3 sync --dryrun` | exit 0, nothing (or only `.gitkeep`s) pending | non-zero exit / AccessDenied / KMS errors |

Cron firing + newest local file older than the newest S3 object = **false
alarm** (nothing to sync — the metric aged out on its own). Local file newer
than S3, or cron entries missing, or dry-run failing = **real failure**;
also check `/home/ubuntu/cron-dr-uploads-sync.log` on the box for the error.

**Durable fix (implemented 2026-07-17):** the check now measures sync
*execution*, not data change. The cron line (§3 above) appends a heartbeat
write after each successful sync:

```
… >> /home/ubuntu/cron-dr-uploads-sync.log 2>&1 && echo ok | aws s3 cp - s3://ea-sys-dr-singapore/heartbeats/uploads-mirror --region ap-southeast-1 >> /home/ubuntu/cron-dr-uploads-sync.log 2>&1
```

and `fetchDr()` uses the newer of `heartbeats/uploads-mirror` and the newest
`uploads/` object (the fallback keeps the card working if the heartbeat is
ever missing — but fallback-only behavior is the false-alarm mode above, so
if the alert fires and the heartbeat object doesn't exist, the crontab lost
the heartbeat suffix). With the heartbeat in place, a stale "Uploads mirror"
row means the sync genuinely didn't run/succeed — treat it as real and run
the triage above.

## Known gaps

- ~~**The DR card's "Uploads mirror" freshness check can false-alarm.**~~
  **✅ FIXED 2026-07-17** — the cron now writes `heartbeats/uploads-mirror`
  after every successful sync and the card ages off that (newest-object
  fallback kept). See the
  [triage section above](#triage-uploads-mirror--xh-ago-stale-on-the-infra-dr-card)
  if the alert fires anyway — post-fix it means the sync genuinely stopped.
- **ECR is Mumbai-only (deploy image registry, added 2026-07-01).** The app now
  deploys as pre-built images from ECR (`…/ea-sys`) — great for a **box-only**
  rebuild (a replacement box pulls in ~1–2 min vs an ~8-min on-box build). But
  ECR lives in `ap-south-1`, so a **full-Mumbai-region loss** takes it down too,
  and a Singapore recovery box can't pull. **Fix:** enable ECR **cross-region
  replication → `ap-southeast-1`** (this bucket's region) so images exist in both.
  Tracked in [ROADMAP.md](../../docs/ROADMAP.md). NOTE: the CI→ECR cutover is
  **complete** (Step 1 + Step 2 shipped 2026-07-01) — deploys now pull from ECR,
  but `scripts/deploy.sh` still falls back to an **on-box build from the GitHub
  checkout** if the pull fails, so a box-only recovery isn't blocked even if ECR
  is briefly unreachable. For a full-region loss, either enable cross-region
  replication (above) or let the Singapore box use that on-box-build fallback.
- **Uploads written during the outage window itself are at risk.** The normal
  flow is Mumbai hourly sync → S3 bucket → DR box pulls on boot. During an
  outage, Mumbai's cron can't run. Uploads that happen *on the DR box* during
  the outage live on its ephemeral EBS volume until step 2 of the post-incident
  runbook above sends them back. If you skip that step or `terraform destroy`
  before syncing, those outage-window uploads are lost. Future fix: a reverse
  cron on the DR box that periodically pushes `public/uploads/` back to S3.
- **Postgres data — ≤1h RPO (Dubai day) / ≤1h (overnight)** via the
  `0 * * * *` `pg_dump` to Singapore (§6 /
  [POSTGRES_BACKUP_PLAN.md](POSTGRES_BACKUP_PLAN.md)). Truly-zero RPO would need
  Supabase PITR (~$25-50/mo). Not enabled today by explicit trade-off — the
  frequent cron + daily Supabase platform backup is sufficient for the stated
  tolerance (and Stripe is the payment system-of-record, so payment data isn't
  at risk in the window).
- **Supabase compute downtime.** If Supabase itself is unreachable (vs
  data-lost), the Singapore DR box still can't serve. Fail-over here
  means restoring the latest `pg_dump` to a NEW Supabase project + DNS
  swap on the DB URL. See [Surgical Recovery §E](#e-restore-the-database-or-one-table-from-a-pg_dump).
- **RTO now includes an ECR *pull*, not a build (2026-07-01).** Since the
  CI→ECR cutover `scripts/deploy.sh` `docker compose pull`s the prebuilt
  `ea-sys:<sha>` web + worker images (~1–2 min) instead of building on the
  box (~8 min) — so a box-rebuild RTO is *faster*, and the recovery box just
  needs ECR reachability (`ecr-pull` on its instance role). **Caveat:** ECR is
  Mumbai-only, so in a full-region failover to Singapore the pull can't reach it
  — `deploy.sh` then **falls back to an on-box build from the GitHub checkout**
  (slower but self-healing), until ECR cross-region replication is enabled.
  To pin a specific image during recovery: `IMAGE_TAG=<sha> sudo -u ubuntu bash
  /home/ubuntu/ea-sys/scripts/deploy.sh`. Rollback/restore-from-registry runbook:
  [AWS_OPERATIONS §5.x "Restore / roll back from the registry"](../../docs/AWS_OPERATIONS.md).

## Cost estimate

When destroyed (99%+ of the time):
- S3 `.env` versions: pennies/month
- KMS key: $1/mo
- **Total: ~$1/mo**

When provisioned (during an outage):
- t3.large in Singapore: ~$0.09/hr
- EIP (while attached): free
- **Total: ~$2/day while running**

## Why the DR bucket is AWS S3, not Supabase Storage's S3 endpoint

Supabase Storage exposes an S3-compatible endpoint for our project
(`https://<project-ref>.storage.supabase.co/storage/v1/s3`, ap-south-1 — same
region as the box and the DB). It is deliberately **NOT** used for any DR
stream, and must never hold the `pg_dump` output:

- **Same failure domain as the database.** The dumps exist to survive the loss
  of the Supabase project. Storing them *in* the Supabase project (same
  account, same credentials, same regional deployment) means an account
  compromise, billing lapse, or Supabase incident takes the DB and its
  backups down together.
- **No lifecycle rules** — our 30-day `db/` auto-expiry would need a
  hand-rolled prune job.
- **No versioning, no KMS** — the DR bucket has both (versioning on,
  customer-managed key).

Where the endpoint IS legitimately useful: if uploads ever move off local disk
(`STORAGE_PROVIDER=supabase`), implement the provider over `@aws-sdk/client-s3`
against this endpoint (one S3 code path, endpoint swap) and mirror
Supabase → this AWS bucket with `rclone` — which restores the cross-provider
separation for uploads. See docs/ARCHITECTURE.md §"File storage".
