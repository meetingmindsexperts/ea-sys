# CloudWatch Logs — operator runbook

**Purpose:** ship structured Pino logs from the Mumbai EC2 box to AWS CloudWatch Logs (ap-south-1) as the third notification path alongside Sentry capture and the SES admin-alert email pipeline.

**Since W0-3 (Nov 9, 2026)** it is also the only place raw container output lives off the box. The web containers no longer mount the Docker socket (a compromised app could drive every container through it and become root on the host), so the `/logs` viewer's old "Docker" source is gone. The agent now runs as root and also ships:

| Group | Source on the box | What it holds |
|---|---|---|
| `ea-sys/docker` | `/var/lib/docker/containers/*/*-json.log` | stdout/stderr of blue, green and the worker **except** pino info/debug lines (already in `ea-sys/app`): warnings, errors, crash traces, OOM and boot failures. Each line carries `attrs.ea_sys_service` = `blue` / `green` / `worker` (compose label); an `include` filter on that label keeps MediaMTX out (it has `ea-sys/mediamtx`). `publish_multi_logs` gives each container file its own stream: without it the agent follows only the most recently written file under a wildcard, and MediaMTX's chatter during a webinar would hide a crashing slot. |
| `ea-sys/nginx-error` | `/var/log/nginx/error.log` | 502s, upstream refusals, TLS and config errors |
| `ea-sys/nginx-timing` | `/var/log/nginx/ea-sys-timing.log` | One line per request with how long it took (since Nov 30, 2026); see "How long did a request take" below |

When the app is down, run **`npm run prod:diagnose`** from a laptop (§"App not loading" below). When it is up, the `/logs` viewer reads these groups as "CloudWatch: containers / app log / nginx errors".

**Why a third path:** Sentry + admin-alert email are already in place and reliable. CloudWatch adds:

- **Cross-region log durability** — Mumbai box could fail; CloudWatch logs survive.
- **Log Insights querying** — SQL-ish queries across structured Pino JSON (find every Stripe webhook failure in the last 24 hours, group `apiLogger.error` by module, etc.).
- **Metric filters + alarms** — count error lines per minute, alarm if it spikes, fire SNS → email. Different signal-to-noise tuning than the admin-alert email's per-error fire.

---

## 1. Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ Mumbai EC2 (ap-south-1)                                     │
│  ┌─────────────────────────────────┐                        │
│  │ Docker containers:              │                        │
│  │   - ea-sys-blue / -green (web)  │                        │
│  │   - ea-sys-worker               │                        │
│  │                                 │                        │
│  │ All write to /app/logs/*.log    │                        │
│  └────────────┬────────────────────┘                        │
│               │ (Docker volume mount)                       │
│               ▼                                             │
│  /home/ubuntu/ea-sys/logs/                                  │
│    ├── app.log      (info + warn + error)                   │
│    └── error.log    (error only)                            │
│               │                                             │
│               │ watched by:                                 │
│               ▼                                             │
│  amazon-cloudwatch-agent (systemd service)                  │
│               │                                             │
│               │ (HTTPS, IAM auth via instance role)         │
│               ▼                                             │
└───────────────┼─────────────────────────────────────────────┘
                ▼
       ┌────────────────────────────────────┐
       │ CloudWatch Logs (ap-south-1)       │
       │  ┌──────────────────────────────┐  │
       │  │ ea-sys/app   (30-day retain) │  │
       │  │ ea-sys/error (90-day retain) │  │
       │  └──────────────────────────────┘  │
       └────────────────────────────────────┘
                ▼
       (optional, §3) metric filter → CloudWatch alarm → SNS topic → email
```

The agent reads the **same Pino log files** that the `/logs` dashboard reads from the SystemLog Postgres table. So:

| Reader | Latency | Best for |
|---|---|---|
| `/logs` dashboard | Realtime (SystemLog Postgres) | Operator self-service investigation, full-text search |
| CloudWatch Logs | ~30s flush window | Cross-region durability, Insights queries, metric-filter alarms |
| `tail -f /home/ubuntu/ea-sys/logs/app.log` | Instant | SSH-into-box emergency debugging |

Three parallel paths, no single point of failure.

---

## 2. One-time setup

### Step 2.1 — IAM policy on the instance role

The Mumbai EC2 box has an instance role (typically `ea-sys-mumbai-ec2-role`). It needs CloudWatch Logs write permissions. Easiest path: attach the AWS-managed `CloudWatchAgentServerPolicy`.

```bash
# Run locally (with AWS CLI configured) OR in CloudShell:

aws iam attach-role-policy \
  --role-name ea-sys-mumbai-ec2-role \
  --policy-arn arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy
```

This grants:
- `logs:CreateLogGroup` / `logs:CreateLogStream` / `logs:PutLogEvents` / `logs:DescribeLogStreams` / `logs:DescribeLogGroups`
- `logs:PutRetentionPolicy`
- A bunch of CloudWatch metrics + EC2 describe permissions (broader than this use case strictly needs, but AWS-managed = always current; the tightening is low ROI)

Verify:
```bash
aws iam list-attached-role-policies --role-name ea-sys-mumbai-ec2-role
```
Should include `CloudWatchAgentServerPolicy`.

### Step 2.1b — Let the app read its logs back (W0-3)

The `/logs` viewer's CloudWatch sources run Logs Insights queries as the instance role, which `CloudWatchAgentServerPolicy` does not cover. Add the inline policy in [logs-read-policy.json](logs-read-policy.json) (`logs:StartQuery` on the four groups: the three the viewer reads and `ea-sys/nginx-timing` for the Infra page's Slowest pages card, `logs:GetQueryResults` / `logs:StopQuery`, which take no resource):

```bash
aws iam put-role-policy \
  --role-name ea-sys-mumbai-ec2-role \
  --policy-name EaSysLogsRead \
  --policy-document file://infra/cloudwatch/logs-read-policy.json

# Verify (both should say "allowed"):
aws iam simulate-principal-policy \
  --policy-source-arn arn:aws:iam::803726282629:role/ea-sys-mumbai-ec2-role \
  --action-names logs:StartQuery logs:GetQueryResults \
  --resource-arns 'arn:aws:logs:ap-south-1:803726282629:log-group:ea-sys/docker:*' \
                  'arn:aws:logs:ap-south-1:803726282629:log-group:ea-sys/nginx-timing:*' \
  --query 'EvaluationResults[].[EvalActionName,EvalDecision]' --output text
```

Without it the viewer shows "CloudWatch logs unavailable" and logs `logs:cloudwatch-unavailable`; nothing else is affected.

The viewer caps a CloudWatch query at the last 24 hours, shows the megabytes each query scanned in its source badge, and skips an auto-refresh tick while a query is still running. Known gap: Docker splits a line over 16 KB, and the continuation pieces carry no pino level, so they ship to `ea-sys/docker` even when the line was info.

### Step 2.2 — Install + configure the agent on the Mumbai box

SSH into the Mumbai box, then:

```bash
cd /home/ubuntu/ea-sys
bash infra/cloudwatch/setup.sh
```

The script:
1. Verifies the IAM role works (`aws sts get-caller-identity`)
2. Installs the AWS CloudWatch agent .deb if not already present
3. Deploys `infra/cloudwatch/amazon-cloudwatch-agent.json` to `/opt/aws/amazon-cloudwatch-agent/etc/`
4. Ensures the `cwagent` system user can read the log files (redundant since the agent runs as root, W0-3; kept so switching back is safe)
5. Starts the systemd service via `amazon-cloudwatch-agent-ctl`
6. Verifies the log groups appear in CloudWatch

Idempotent — safe to re-run any time. Use it as the update path when this repo's `amazon-cloudwatch-agent.json` changes.

### Step 2.3 — Verify logs are flowing

After setup completes, generate some activity (load the dashboard, fire any error), then:

```bash
# Tail the live stream from your local terminal:
aws logs tail ea-sys/app --follow --region ap-south-1

# Or just describe the streams to confirm they exist:
aws logs describe-log-streams \
  --log-group-name ea-sys/app \
  --region ap-south-1
```

Within 1-2 minutes you should see Pino-formatted JSON lines streaming in.

---

## 3. Optional — alarm on error-log spikes (deferred, but documented)

> **Status (2026-07-06):** Outage/uptime alerting is now **LIVE** — a Route 53
> health check → CloudWatch alarm `ea-sys-health-down` → SNS `ea-sys-alerts`
> (in `us-east-1`), plus an external Uptime Robot monitor. See
> [`docs/AWS_OPERATIONS.md` §1.7](../../docs/AWS_OPERATIONS.md) for the live
> setup + verify/test commands. The **error-log-spike** alarm below is still the
> deferred piece — note it would live in **`ap-south-1`** (where `ea-sys/error`
> is) and so needs its own SNS topic there; SNS is regional and `ea-sys-alerts`
> is in `us-east-1`.

The runbook above gets logs INTO CloudWatch. To get **alarms OUT** of CloudWatch (so you're notified of error spikes without needing to check the dashboard), three more steps:

### Step 3.1 — Create an SNS topic + subscribe your email

```bash
# Create the topic
aws sns create-topic \
  --name ea-sys-cloudwatch-alarms \
  --region ap-south-1

# Subscribe your email (replace the address)
aws sns subscribe \
  --topic-arn arn:aws:sns:ap-south-1:<ACCOUNT_ID>:ea-sys-cloudwatch-alarms \
  --protocol email \
  --notification-endpoint krishna@meetingmindsdubai.com \
  --region ap-south-1
```

You'll get a confirmation email — click the "Confirm subscription" link.

### Step 3.2 — Create a metric filter on `ea-sys/error`

```bash
aws logs put-metric-filter \
  --log-group-name ea-sys/error \
  --filter-name error-log-count \
  --filter-pattern '{ $.level >= 50 }' \
  --metric-transformations \
      metricName=EaSysErrorCount,\
      metricNamespace=EA-SYS,\
      metricValue=1,\
      defaultValue=0 \
  --region ap-south-1
```

The filter pattern `{ $.level >= 50 }` matches Pino's `error` level (50 = error, 60 = fatal). Pino's `info` = 30 and `warn` = 40, so this excludes them.

### Step 3.3 — Create an alarm on the metric

```bash
aws cloudwatch put-metric-alarm \
  --alarm-name ea-sys-error-log-spike \
  --alarm-description "Fires when EA-SYS produces > 5 error logs in 5 minutes" \
  --metric-name EaSysErrorCount \
  --namespace EA-SYS \
  --statistic Sum \
  --period 300 \
  --evaluation-periods 1 \
  --threshold 5 \
  --comparison-operator GreaterThanThreshold \
  --treat-missing-data notBreaching \
  --alarm-actions arn:aws:sns:ap-south-1:<ACCOUNT_ID>:ea-sys-cloudwatch-alarms \
  --region ap-south-1
```

The 5-errors-in-5-minutes threshold is a starting point. Tune by watching false positives over a week.

**Comparison to the existing SES admin-alert pipeline:**
- SES admin-alert: fires per individual error (with 1-hour dedupe per error message). High signal, low noise per error.
- CloudWatch alarm: fires when error COUNT spikes. High signal for spike events; ignores singletons.

Both are useful. Together: SES catches new error patterns; CloudWatch catches volume anomalies.

---

## 4. Operational notes

### Cost

CloudWatch Logs pricing (Mumbai region, June 2026):
- Ingest: $0.76 per GB
- Storage: $0.03 per GB-month (after retention period above, lines are deleted)
- Insights query scan: $0.0076 per GB scanned

Current EA-SYS log volume: rough estimate ~50-200 MB/month. **Cost is well under $1/month at current scale.**

Budget alert recommended:
```bash
aws budgets create-budget \
  --account-id <ACCOUNT_ID> \
  --budget '{"BudgetName":"ea-sys-cloudwatch","BudgetLimit":{"Amount":"10","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
  --region us-east-1  # Budgets always in us-east-1
```

### Updating the agent config

The config in this repo (`infra/cloudwatch/amazon-cloudwatch-agent.json`) is the source of truth. To roll out a change:

1. Edit the file in this repo
2. Commit + push (deploy doesn't auto-roll out — agent config is host-side, not container-side)
3. SSH to the Mumbai box
4. `cd /home/ubuntu/ea-sys && bash infra/cloudwatch/setup.sh`

The setup script re-applies the config + restarts the systemd service.

### MediaMTX log (Nov 5, 2026)

Why a webinar stream dropped is only in MediaMTX's own lines (the RTMP connection opening, publishing,
and closing with its cause). Since Nov 5, 2026 MediaMTX also writes them to `logs/mediamtx.log`
(`mediamtx.yml` `logFile`, mounted by `docker-compose.prod.yml`), and the agent ships that file to
the `ea-sys/mediamtx` group (30 days). No IAM change: `CloudWatchAgentServerPolicy` covers any group.

One-time box steps, as `ubuntu` in `/home/ubuntu/ea-sys`, **outside a live webinar** (step 3 drops
any stream being pushed for a few seconds):

```bash
# 1. Rotation (MediaMTX does not rotate its own file). Archives, never deletes early.
sudo cp infra/cloudwatch/mediamtx.logrotate /etc/logrotate.d/ea-sys-mediamtx
sudo logrotate -d /etc/logrotate.d/ea-sys-mediamtx      # dry run: must show no error

# 2. Ship the new file (re-applies the agent config).
bash infra/cloudwatch/setup.sh

# 3. Restart MediaMTX with the new config and mount (deploy.sh never restarts it).
docker compose -f docker-compose.prod.yml up -d --force-recreate mediamtx

# 4. Check: the file grows, and CloudWatch receives it.
tail -n 5 logs/mediamtx.log
aws logs tail ea-sys/mediamtx --since 10m --region ap-south-1
```

The same restart is the moment to switch on publish authorisation (`docs/LIVE_STREAMING.md`,
"Publish authorisation"), so MediaMTX is restarted once, not twice.

### Troubleshooting

**Agent isn't shipping any logs:**
```bash
# Check service status
sudo systemctl status amazon-cloudwatch-agent

# Tail the agent's own log
sudo tail -f /opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log
```

Common causes:
- IAM role missing the policy → `aws sts get-caller-identity` from the box should work; `aws logs describe-log-groups` should NOT error with AccessDenied
- File permissions → `cwagent` user must be able to read `/home/ubuntu/ea-sys/logs/*.log`
- Egress firewall → port 443 to `logs.ap-south-1.amazonaws.com` must be reachable

**Agent runs but no logs appear in CloudWatch (the most common failure):**

Most likely cause: `cwagent` lacks read access to the log files. Common scenarios:
- `/home/ubuntu` is mode `0700` or `0750`, blocking traversal for non-ubuntu users (this is the Ubuntu default on some installs)
- Files have correct mode `0644` but the parent dir blocks access

The setup script now applies ACLs to surgically grant cwagent the access it needs (without loosening permissions on `/home/ubuntu` for other users). If you skipped the setup script or it ran before this fix landed, apply manually:

```bash
sudo setfacl -m u:cwagent:rx /home/ubuntu
sudo setfacl -m u:cwagent:rx /home/ubuntu/ea-sys
sudo setfacl -m u:cwagent:rx /home/ubuntu/ea-sys/logs
sudo find /home/ubuntu/ea-sys/logs -type f -name "*.log" -exec sudo setfacl -m u:cwagent:r {} \;
sudo setfacl -d -m u:cwagent:r /home/ubuntu/ea-sys/logs
sudo systemctl restart amazon-cloudwatch-agent

# Verify:
sudo -u cwagent test -r /home/ubuntu/ea-sys/logs/app.log && echo "OK" || echo "STILL BROKEN"
```

The default ACL (`-d`) on the logs dir is critical — without it, new log files created after Pino rotation lose the cwagent access and the agent silently stops shipping new data.

**Logs flowing but not seeing what you expect:**
- The Pino JSON is shipped as-is. Each line is one log event. The `level` field tells you severity (30=info, 40=warn, 50=error, 60=fatal).
- CloudWatch Insights queries: use `fields @timestamp, level, msg, module` + `filter level >= 50` to see all errors.

**Want to stop the agent without uninstalling:**
```bash
sudo systemctl stop amazon-cloudwatch-agent
sudo systemctl disable amazon-cloudwatch-agent
```
Re-enable: `sudo systemctl enable --now amazon-cloudwatch-agent`.

---

## How long did a request take (Nov 30, 2026)

Until this group existed nothing on the server recorded how long a request took, so "the dashboard took 3 seconds this morning" could not be looked up. nginx now writes one line per request to `/var/log/nginx/ea-sys-timing.log` (the block is in `deploy/nginx.conf`), and the agent ships it as `ea-sys/nginx-timing`, kept 30 days.

```
2026-11-30T09:05:13+00:00 200 GET /dashboard rt=0.212 urt=0.208 bytes=61988 ip=203.0.113.7
```

- `rt` is the whole request in seconds, from the first byte nginx read to the last byte it sent. A slow connection on the person's side makes it longer.
- `urt` is the app's part. `-` means nginx answered by itself (a redirect, a refusal). `rt` high with `urt` low is the network or the person's connection; both high is the app or the database.
- Not logged: `/_next/`, `/uploads/`, `/stream/`, `/pdfjs/`, the favicon and `/api/health`.
- The path has no query string, and a secret link's token is written as `<token>`. Ids are kept.
- A long-lived request (the assistant's `/api/mcp` stream, a large upload or export) is slow by nature: read it as such.

The slowest requests, last 24 hours (CloudWatch, Logs Insights, group `ea-sys/nginx-timing`):

```
parse @message "* * * * rt=* urt=* bytes=* ip=*" as at, status, method, path, rt, urt, bytes, ip
| filter rt >= 1
| sort rt desc
| limit 50
```

Which pages are slow as a rule (the median, the 95th percentile and the worst, per path):

```
parse @message "* * * * rt=* urt=* bytes=* ip=*" as at, status, method, path, rt, urt, bytes, ip
| stats count(*) as requests, pct(rt, 50) as median, pct(rt, 95) as p95, max(rt) as worst by method, path
| filter requests >= 5
| sort p95 desc
| limit 40
```

One person's slow morning: add `| filter ip = "..."` after the `parse` line, or `| filter path like "/dashboard"`.

**In the app (Dec 1, 2026):** the Infra page's "Slowest pages" card runs the second query for the last 24 hours, grouped by page with ids written `{id}` (`src/lib/infra/slow-pages.ts`), and keeps the answer ten minutes. It needs the server's role to read this group: `ea-sys/nginx-timing` is in [logs-read-policy.json](logs-read-policy.json), applied with the `put-role-policy` command in Step 2.1b. Until that is applied the card says the role may not read the log yet.

Both queries were run on the first real lines on Nov 30, 2026; `sort rt desc` sorts as a number. `/health` is most of the lines: Route 53's health check asks it every 30 seconds from about fifteen places. Add `| filter path != "/health"` to leave it out.

On a rebuilt server the nginx block comes with `deploy/nginx.conf`; run `bash infra/cloudwatch/setup.sh` for the agent.

## App not loading: diagnose in minutes

The `/logs` page cannot help when the app is down, so start from a laptop:

```bash
npm run prod:diagnose            # last 15 minutes
MINUTES=60 npm run prod:diagnose
```

Read-only ([scripts/prod-diagnose.sh](../../scripts/prod-diagnose.sh)): it never changes AWS or opens a session on the box. Reading its six sections:

| What you see | Likely cause | Next |
|---|---|---|
| 1. `000` on both URLs, 2. box `running` / `ok` | nginx down, or the box is out of memory or CPU credits | 3. alarms; 5. nginx errors; SSM in and `systemctl status nginx` |
| 1. `000`, 2. status `impaired` or not `running` | The instance itself | AWS console → EC2 → instance status checks; reboot is the owner's call |
| 1. `502` / `504` | nginx is up, no app slot answers | 4. container output: a crash trace or `JavaScript heap out of memory` from `[blue]`/`[green]`; 5. `connect() failed (111: Connection refused)` names the dead upstream |
| 1. `/api/health` 503 with `database` not connected | Postgres or pgbouncer | 4. `[blue]` lines for `P1001` / `ECONNREFUSED`; the database runbook |
| 1. `/api/health` 200, `/worker/health` failing | Worker only: the site works, background jobs stop | 4. `[worker]` lines; [worker/README.md](../../worker/README.md) |
| Everything 200 but users report errors | A page or route, not the box | 6. app errors; Sentry |

The script ends with the SSM and `docker` commands to run on the box yourself if the logs are not enough.

---

## 5. Relation to other observability layers

| Layer | What it captures | Latency | Persistence |
|---|---|---|---|
| **Pino → stdout** | Every log line | Instant | Lost on container restart |
| **`./logs/app.log` file** | Same | Instant | Host disk, rotated by Pino |
| **SystemLog Postgres table** | Same, batched | ~2-5s | DB, included in DR backups |
| **`/logs` dashboard** | Reads SystemLog, the log file, or CloudWatch (containers, app log, nginx errors) | Instant to ~5s | N/A (UI) |
| **Sentry** | Errors only | ~30s | Sentry cloud (US-east) |
| **SES admin-alert email** | Errors only, dedup'd 1/hr per message | ~10s | Inbox |
| **CloudWatch Logs** | Everything, plus raw container output (`ea-sys/docker`) and nginx errors | ~30s | AWS, cross-region durable |
| **CloudWatch alarm → SNS** | Error rate spikes | ~1-2min | Email |

CloudWatch Logs is the only path that combines **everything captured** + **AWS-native durability** + **alarms on aggregate rates**. The other paths are individually useful but have specific gaps that CloudWatch fills.

---

*Last updated: November 9, 2026 (W0-3: Docker socket removed, container and nginx groups, `prod:diagnose`). Setup script: `infra/cloudwatch/setup.sh`. Agent config: `infra/cloudwatch/amazon-cloudwatch-agent.json`.*
