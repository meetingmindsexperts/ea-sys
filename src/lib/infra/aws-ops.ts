/**
 * Infra / Ops snapshot — read-only signals for the admin panel.
 *
 * Pulls a small set of high-value infra signals ON DEMAND (never polled) and
 * caches the result for 60s so hammering the refresh button can't run up AWS
 * cost. Every source is wrapped independently: one failing (e.g. IAM not yet
 * granted) degrades that card to an error state, never the whole panel.
 *
 *   - Deploys : GitHub Actions "Deploy to EC2" runs (needs GITHUB_OPS_TOKEN).
 *   - SES     : sending enabled / sandbox / 24h quota + 24h send-bounce-
 *               complaint counts + latest reputation rates.
 *   - Alarms  : any CloudWatch alarm currently in ALARM.
 *   - Metrics : EC2 CPU %, CPU credit balance (t3 throttle), memory, disk.
 *
 * Server-only. Region + credentials come from the same chain as SES (env →
 * instance role). IAM needed on the instance role: cloudwatch:DescribeAlarms,
 * cloudwatch:GetMetricData, ses:GetAccount. See docs/INFRA_OPS.md.
 */
import {
  CloudWatchClient,
  DescribeAlarmsCommand,
  GetMetricDataCommand,
  type MetricDataQuery,
} from "@aws-sdk/client-cloudwatch";
import { SESv2Client, GetAccountCommand } from "@aws-sdk/client-sesv2";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  S3Client,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  GetBucketVersioningCommand,
  GetBucketEncryptionCommand,
  GetPublicAccessBlockCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketLoggingCommand,
  ListBucketMetricsConfigurationsCommand,
} from "@aws-sdk/client-s3";
import { apiLogger } from "@/lib/logger";
// Tenancy (item 5, Aug 11 2026): the snapshot is SCOPE-AWARE. Reads that touch
// RLS-policied tables (Registration, Payment, EmailLog, ScheduledEmail,
// CertificateIssueRun, Abstract) go through the privileged lane ONLY for the
// platform view; an org view runs them on the normal client inside that org's
// tenant lane, with an organizationId filter so it is correct on master too.
// Un-policied infra tables (SystemLog, JobRun, Event) stay on the normal
// client throughout, keeping the privileged surface as narrow as it can be.
// See InfraScope below.
import { db, dbOperator } from "@/lib/db";
import { runWithTenant } from "@/lib/tenant-context";
import { EXPECTED_JOBS } from "@/lib/worker-jobs";
import { getBuildInfo } from "@/lib/build-info";
import { getAlertSilence } from "@/lib/admin-alert";
import { readAccountActivityAsOperator, type AccountActivity } from "@/lib/agent/operator-account-activity";

const REGION = process.env.AWS_CLOUDWATCH_REGION || process.env.AWS_REGION || "ap-south-1";
const SES_REGION = process.env.AWS_SES_REGION || process.env.AWS_REGION || "ap-south-1";
const CACHE_MS = 60_000;

let cwClient: CloudWatchClient | null = null;
function getCw(): CloudWatchClient {
  if (!cwClient) cwClient = new CloudWatchClient({ region: REGION });
  return cwClient;
}
let sesClient: SESv2Client | null = null;
function getSes(): SESv2Client {
  if (!sesClient) sesClient = new SESv2Client({ region: SES_REGION });
  return sesClient;
}
let s3Client: S3Client | null = null;
function getS3(): S3Client {
  if (!s3Client) s3Client = new S3Client({ region: DR_REGION });
  return s3Client;
}
// The uploads bucket (Mumbai) is in a different region from the DR bucket
// (Singapore), and an S3 client is bound to one region, so it gets its own.
let uploadsS3Client: S3Client | null = null;
function getUploadsS3(region: string): S3Client {
  if (!uploadsS3Client) uploadsS3Client = new S3Client({ region });
  return uploadsS3Client;
}
/** Test seam: drop the cached clients so a re-mocked SDK is picked up. */
export function resetInfraClients(): void {
  s3Client = null;
  uploadsS3Client = null;
  cwClient = null;
}

// Disaster-recovery bucket (Singapore). scripts/dr-pg-dump.sh writes
// db/{YYYY}/{MM}/{DD-HH}-mumbai.dump here on a cron — and until now NOTHING
// ever read it back. Backups could have silently stopped weeks ago and the
// first anyone would know is a restore that finds nothing there. Reading the
// newest object's age is the cheapest possible "is the backup alive" check.
const DR_BUCKET = process.env.DR_BUCKET || "ea-sys-dr-singapore";
const DR_REGION = process.env.DR_REGION || "ap-southeast-1";
const DR_PREFIX = "db/";
/** Dumps run 10×/day (2-hourly, 4h night gap); older than this is a red flag. */
const BACKUP_STALE_HOURS = 18;

/**
 * Complete listing of a DR-bucket prefix — follows ContinuationToken so the
 * newest object can never fall off a truncated first page. S3 returns keys in
 * lexicographic order, which for our date-shaped keys means OLDEST first — so
 * a single capped page silently hides the newest objects once the prefix
 * outgrows it. That was the July 20, 2026 "backup stale" false alarm: db/
 * crossed 200 objects (10 dumps/day under the 30-day lifecycle) and the old
 * MaxKeys:200 single call reported a 21h-old dump as "newest".
 */
const LIST_MAX_PAGES = 10; // 10k objects — far above any expected prefix size
type ListedObject = { Key?: string; Size?: number; LastModified?: Date };
/**
 * Bounded listing of any bucket + prefix. `truncated` is reported rather than
 * hidden so a caller can say "inventory incomplete" instead of showing a count
 * that is silently 10,000 short. `startAfter` lets a caller skip a known-old
 * range (used for date-named access logs) without walking the whole history.
 */
async function listObjectsBounded(
  client: S3Client,
  bucket: string,
  prefix: string,
  startAfter?: string,
): Promise<{ objects: ListedObject[]; truncated: boolean }> {
  const objects: ListedObject[] = [];
  let token: string | undefined;
  for (let page = 0; page < LIST_MAX_PAGES; page++) {
    const out = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        MaxKeys: 1000,
        ContinuationToken: token,
        StartAfter: token ? undefined : startAfter,
      }),
    );
    objects.push(...(out.Contents ?? []));
    if (!out.IsTruncated || !out.NextContinuationToken) return { objects, truncated: false };
    token = out.NextContinuationToken;
  }
  // No silent caps: a prefix past LIST_MAX_PAGES pages logs loudly instead of
  // quietly reporting a wrong "newest" again.
  apiLogger.warn({ bucket, prefix, pages: LIST_MAX_PAGES }, "infra:s3-list-truncated");
  return { objects, truncated: true };
}
async function listAllObjects(prefix: string): Promise<ListedObject[]> {
  return (await listObjectsBounded(getS3(), DR_BUCKET, prefix)).objects;
}

// ── Types ──────────────────────────────────────────────────────────
/**
 * `operator-only` (Aug 11, 2026): the panel exists but this AUDIENCE may not
 * see it. Distinct from `unconfigured` (nothing to show) and `error`
 * (something broke), because both of those would misdescribe a deliberate
 * boundary, and a panel that quietly renders empty is how a tenant concludes
 * their logs are clean when they are simply not being shown.
 */
type SourceStatus = "ok" | "error" | "unconfigured" | "operator-only";

export interface DeployRun {
  title: string;
  status: string;
  conclusion: string | null;
  event: string;
  createdAt: string;
  url: string;
}
export interface AlarmRow {
  name: string;
  metric: string;
  reason: string;
  since: string | null;
}
export interface MetricValue {
  label: string;
  value: number | null;
  unit: string;
}
export interface SesInfo {
  sendingEnabled: boolean;
  sandbox: boolean;
  max24Hour: number | null;
  sentLast24Hours: number | null;
  maxSendRate: number | null;
  bounceRate: number | null; // 0..1
  complaintRate: number | null; // 0..1
  send24h: number | null;
  bounce24h: number | null;
  complaint24h: number | null;
}

export interface JobStatus {
  job: string;
  cadence: string; // human-readable schedule (or "" for an unexpected/unknown job)
  lastStatus: string | null; // "OK" | "FAILED" | null (never run)
  lastRunAt: string | null;
  lastDurationMs: number | null;
  lastError: string | null;
  ok24h: number;
  failed24h: number;
}

export interface LogRow {
  level: string;
  module: string;
  message: string;
  at: string;
}
export interface EmailFailRow {
  to: string;
  subject: string;
  error: string | null;
  templateSlug: string | null;
  at: string;
}

export interface BuildIdentity {
  gitSha: string;
  gitShaShort: string;
  builtAt: string | null;
  slot: string | null;
  hostname: string;
}
export interface DbStatus {
  connected: boolean;
  latencyMs: number | null;
}
export interface WorkerJobLive {
  name: string;
  schedule: string;
  lastTickAt: string | null;
  stale: boolean;
}
export interface WorkerLive {
  reachable: boolean;
  uptimeSeconds: number | null;
  gitSha: string | null;
  jobs: WorkerJobLive[];
  staleJobs: string[];
}
export interface QueueDepth {
  label: string;
  value: number;
  /** Above this, the number is a problem rather than a fact. */
  warnAbove: number;
  hint: string;
}
export interface BackupStatus {
  latestKey: string | null;
  latestAt: string | null;
  ageHours: number | null;
  stale: boolean;
  bucket: string;
}
export interface AlertStatus {
  silencedUntil: string | null;
}
export interface Heartbeat {
  registrations24h: number;
  registrations7d: number;
  payments24h: number;
  checkIns24h: number;
  abstracts24h: number;
  emailsSent24h: number;
  liveEvents: number;
  nextEventName: string | null;
  nextEventStartsAt: string | null;
}
export interface ErrorTrendBucket {
  hour: string;
  errors: number;
  warns: number;
}
export interface AbuseStat {
  label: string;
  value: number;
  hint: string;
}
export interface DrArtifact {
  label: string;
  prefix: string;
  latestAt: string | null;
  ageHours: number | null;
  staleAfterHours: number;
  stale: boolean;
  /** Objects under the prefix (bounded listing). The uploads row is compared against the source bucket. */
  objectCount: number;
  /** True when the listing hit its page cap, so objectCount is a floor, not a count. */
  listingTruncated: boolean;
  /** Last time the sync COMPLETED cleanly; null for streams that write no heartbeat. */
  heartbeatAt: string | null;
  /** Last time anything actually LANDED. Differs from the heartbeat on a partial failure. */
  newestObjectAt: string | null;
}

// ── Uploads storage (the S3 bucket behind /uploads, live since Sep 7, 2026) ──
export interface UploadsPrefixRow {
  prefix: string;
  objects: number;
  bytes: number;
}
export interface UploadsCheck {
  label: string;
  /** null = could not be read (usually a missing IAM action), which is not a pass. */
  ok: boolean | null;
  /** What a failed check means for the digest: critical pages, warn is an open item, info is a cost hint. */
  severity: "critical" | "warn" | "info";
  detail: string;
}
export interface UploadsRequestMetrics {
  /** False until request metrics are enabled on the bucket (a paid, per-bucket toggle). */
  enabled: boolean;
  filterId: string;
  all: number | null;
  get: number | null;
  put: number | null;
  errors4xx: number | null;
  errors5xx: number | null;
  firstByteMs: number | null;
}
export interface UploadsAccessLogs {
  /** null = the logging configuration could not be read. */
  enabled: boolean | null;
  targetBucket: string | null;
  targetPrefix: string | null;
  partitioned: boolean;
  /** Newest log object delivered in the last two days, if the log bucket is listable. */
  newestLogAt: string | null;
  logObjects24h: number | null;
  error?: string;
}
export interface UploadsStorage {
  provider: "local" | "supabase" | "s3";
  bucket: string;
  region: string;
  objectCount: number;
  totalBytes: number;
  /** Objects older than the mirror grace window; every one of these has had several hourly mirror runs to be copied. */
  objectsOlderThanGrace: number;
  mirrorGraceHours: number;
  inventoryTruncated: boolean;
  newestKey: string | null;
  newestAt: string | null;
  byPrefix: UploadsPrefixRow[];
  versions: { noncurrentCount: number; noncurrentBytes: number; deleteMarkers: number; truncated: boolean } | null;
  /** S3's own daily storage metrics (free, lag up to 48h; null until the first datapoint). */
  cloudwatch: { sizeBytes: number | null; objectCount: number | null; asOf: string | null };
  requests: UploadsRequestMetrics;
  checks: UploadsCheck[];
  accessLogs: UploadsAccessLogs;
}

/**
 * The Event Agent's use over the last 24 hours (docs/AGENT_ARCHITECTURE_REVIEW.md
 * §4.6): what the stored runs say, org-scoped for a tenant, totals for the
 * operator. Counts only; nothing here names a person or an event.
 */
export interface AgentUsage {
  runs24h: number;
  /** Runs that ended in a provider or unexpected error. */
  failed24h: number;
  /** Runs stopped by the step limit. */
  turnLimit24h: number;
  /** Runs still marked RUNNING an hour or more after they started: a crashed process. */
  stuck24h: number;
  toolCalls24h: number;
  writes24h: number;
  refusals24h: number;
  approvalsRequested24h: number;
  approvalsRun24h: number;
  toolErrors24h: number;
  people24h: number;
  tokens24h: number;
  runs7d: number;
}

export interface InfraSnapshot {
  /**
   * Who this snapshot was built for. The page needs it: a tenant is shown a
   * SERVICE HEALTH view of their own work, not a stripped-down copy of the
   * operator's infrastructure page with a dozen "not for you" placeholders.
   */
  scope: "platform" | "org";
  generatedAt: string;
  region: string;
  build: BuildIdentity;
  database: { status: SourceStatus; error?: string; info: DbStatus | null };
  worker: { status: SourceStatus; error?: string; info: WorkerLive | null };
  queues: { status: SourceStatus; error?: string; rows: QueueDepth[] };
  heartbeat: { status: SourceStatus; error?: string; info: Heartbeat | null };
  errorTrend: { status: SourceStatus; error?: string; buckets: ErrorTrendBucket[] };
  abuse: { status: SourceStatus; error?: string; rows: AbuseStat[] };
  dr: { status: SourceStatus; error?: string; rows: DrArtifact[] };
  uploads: { status: SourceStatus; error?: string; info: UploadsStorage | null };
  backup: { status: SourceStatus; error?: string; info: BackupStatus | null };
  alerts: { status: SourceStatus; error?: string; info: AlertStatus | null };
  deploys: { status: SourceStatus; error?: string; runs: DeployRun[] };
  ses: { status: SourceStatus; error?: string; info: SesInfo | null };
  alarms: { status: SourceStatus; error?: string; inAlarm: AlarmRow[] };
  metrics: { status: SourceStatus; error?: string; instanceId: string | null; values: MetricValue[] };
  jobs: { status: SourceStatus; error?: string; workerLastSeen: string | null; rows: JobStatus[] };
  recentErrors: { status: SourceStatus; error?: string; rows: LogRow[] };
  emailFailures: { status: SourceStatus; error?: string; rows: EmailFailRow[] };
  agent: { status: SourceStatus; error?: string; info: AgentUsage | null };
  /** Password resets and account sign-ups in the last 24 hours, with seven days of asked against completed. Operator only: whole deployment. */
  accounts: { status: SourceStatus; error?: string; info: AccountActivity | null };
}

/**
 * Who is this snapshot for (multi-tenancy item 5, owner decision Aug 11 2026)?
 *
 * The infra cards (CPU, disk, alarms, SES, deploys) are the same for everyone.
 * The BUSINESS counters are not: the platform operator wants the totals across
 * every tenant, while a tenant's own ADMIN must see only their org. Rather
 * than narrow the page to operators, the snapshot takes the audience as a
 * parameter.
 *
 * The scope decides two things together, and they must agree:
 *   - which client (privileged lane for platform, normal client for an org),
 *   - and the org filter on each counted query.
 * On master there is no RLS, so the FILTER is what actually scopes an org
 * view; on the platform the lane enforces it as well. Belt and braces, and it
 * means the org view is already correct today rather than only after RLS.
 */
export type InfraScope = { kind: "platform" } | { kind: "org"; orgId: string };

/**
 * Cache key. Keyed on the scope because the whole point of the scope is that
 * two audiences get DIFFERENT numbers; a single shared cache entry would serve
 * one audience's totals to the other, which is the exact leak the scope exists
 * to prevent. Bounded by the number of orgs on the instance, and entries are
 * tiny.
 */
function cacheKey(scope: InfraScope): string {
  return scope.kind === "platform" ? "platform" : `org:${scope.orgId}`;
}

const cache = new Map<string, { at: number; snap: InfraSnapshot }>();

/** Privileged lane for the platform view; the normal client for an org view. */
function scopedClient(scope: InfraScope) {
  return scope.kind === "platform" ? dbOperator : db;
}
/**
 * Org filter for a model whose `organizationId` is NOT NULL (ScheduledEmail,
 * Event). Plain equality is exact here: there is no null pool to miss.
 */
function scopeWhere(scope: InfraScope) {
  return scope.kind === "org" ? { organizationId: scope.orgId } : {};
}

/**
 * Org filter for a model whose `organizationId` is NULLABLE: Registration,
 * Payment, Abstract, EmailLog, CertificateIssueRun. Matches the tenant's rows
 * OR rows with no org at all, and the OR is load-bearing (added Aug 11, 2026
 * after review).
 *
 * An equality filter drops NULL, and auth emails (password reset, team
 * invitation, reviewer invitation) are written from unwrapped auth routes and
 * are exactly that null population. Filtering them out gave the "recent email
 * failures" card a silent blind spot on the one class of mail whose failure
 * nobody would otherwise notice: an ADMIN sees an empty card and concludes
 * mail is healthy.
 *
 * Including NULL is safe on the platform because the LANE already excludes it:
 * every policy matches `organizationId = current_setting('app.current_org')`,
 * which NULL never satisfies, and the asymmetric policies say so explicitly.
 * The filter restores the correct master view; the lane keeps the tenant
 * boundary. Each layer does its own job.
 *
 * ⚠ Spreads an `OR`, so never add it to a `where` that already has one: the
 * later key wins and would silently drop the org scope.
 */
function scopeWhereWithNullPool(scope: InfraScope) {
  return scope.kind === "org"
    ? { OR: [{ organizationId: scope.orgId }, { organizationId: null }] }
    : {};
}

/** Run an org-scoped read inside its tenant lane; platform reads need none. */
function inScope<T>(scope: InfraScope, fn: () => Promise<T>): Promise<T> {
  return scope.kind === "org" ? runWithTenant(scope.orgId, fn) : fn();
}

// ── Helpers ────────────────────────────────────────────────────────

/** Discover the instance id via IMDSv2, falling back to EC2_INSTANCE_ID. */
async function getInstanceId(): Promise<string | null> {
  if (process.env.EC2_INSTANCE_ID) return process.env.EC2_INSTANCE_ID;
  try {
    const tokenRes = await fetch("http://169.254.169.254/latest/api/token", {
      method: "PUT",
      headers: { "X-aws-ec2-metadata-token-ttl-seconds": "60" },
      signal: AbortSignal.timeout(800),
    });
    if (!tokenRes.ok) return null;
    const token = await tokenRes.text();
    const idRes = await fetch("http://169.254.169.254/latest/meta-data/instance-id", {
      headers: { "X-aws-ec2-metadata-token": token },
      signal: AbortSignal.timeout(800),
    });
    if (!idRes.ok) return null;
    return (await idRes.text()).trim() || null;
  } catch {
    return null; // not on EC2 (local dev) — metrics card shows "unconfigured"
  }
}

function friendlyAwsError(err: unknown): string {
  const name = (err as { name?: string })?.name || "";
  const msg = (err as { message?: string })?.message || String(err);
  if (name === "AccessDeniedException" || /not authorized|AccessDenied/i.test(msg)) {
    return "Missing IAM permission — add the read-only policy to the instance role (see docs/INFRA_OPS.md).";
  }
  return msg;
}

/** Latest non-null value of a GetMetricData result id. */
function latest(values: (number | undefined)[] | undefined): number | null {
  if (!values) return null;
  for (const v of values) if (v != null && !Number.isNaN(v)) return v;
  return null;
}

// ── Sources ────────────────────────────────────────────────────────

async function fetchDeploys(): Promise<InfraSnapshot["deploys"]> {
  const token = process.env.GITHUB_OPS_TOKEN;
  const repo = process.env.GITHUB_OPS_REPO || "meetingmindsexperts/ea-sys";
  if (!token) return { status: "unconfigured", runs: [] };
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=10`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { status: "error", error: `GitHub API ${res.status}`, runs: [] };
    const data = (await res.json()) as {
      workflow_runs?: Array<{
        display_title: string;
        status: string;
        conclusion: string | null;
        event: string;
        created_at: string;
        html_url: string;
      }>;
    };
    const runs: DeployRun[] = (data.workflow_runs || []).slice(0, 10).map((r) => ({
      title: r.display_title,
      status: r.status,
      conclusion: r.conclusion,
      event: r.event,
      createdAt: r.created_at,
      url: r.html_url,
    }));
    return { status: "ok", runs };
  } catch (err) {
    apiLogger.warn({ err }, "infra:deploys-failed");
    return { status: "error", error: (err as Error).message, runs: [] };
  }
}

async function fetchAlarms(): Promise<InfraSnapshot["alarms"]> {
  try {
    const out = await getCw().send(
      new DescribeAlarmsCommand({ StateValue: "ALARM", MaxRecords: 50 }),
    );
    const inAlarm: AlarmRow[] = (out.MetricAlarms || []).map((a) => ({
      name: a.AlarmName || "(unnamed)",
      metric: [a.Namespace, a.MetricName].filter(Boolean).join(" · ") || "—",
      reason: a.StateReason || "",
      since: a.StateUpdatedTimestamp ? a.StateUpdatedTimestamp.toISOString() : null,
    }));
    return { status: "ok", inAlarm };
  } catch (err) {
    apiLogger.warn({ err }, "infra:alarms-failed");
    return { status: "error", error: friendlyAwsError(err), inAlarm: [] };
  }
}

async function fetchSes(): Promise<InfraSnapshot["ses"]> {
  try {
    const [account, metrics] = await Promise.all([
      getSes().send(new GetAccountCommand({})),
      // 24h SES counts + latest reputation rates.
      getCw()
        .send(
          new GetMetricDataCommand({
            StartTime: new Date(Date.now() - 24 * 3600_000),
            EndTime: new Date(),
            ScanBy: "TimestampDescending",
            MetricDataQueries: [
              sesMetric("send", "Send", 86_400, "Sum"),
              sesMetric("bounce", "Bounce", 86_400, "Sum"),
              sesMetric("complaint", "Complaint", 86_400, "Sum"),
              sesMetric("brate", "Reputation.BounceRate", 300, "Average"),
              sesMetric("crate", "Reputation.ComplaintRate", 300, "Average"),
            ],
          }),
        )
        .catch(() => null), // reputation/count metrics are best-effort
    ]);
    const byId = new Map((metrics?.MetricDataResults || []).map((r) => [r.Id, r.Values]));
    const info: SesInfo = {
      sendingEnabled: account.SendingEnabled ?? false,
      sandbox: account.ProductionAccessEnabled === false,
      max24Hour: account.SendQuota?.Max24HourSend ?? null,
      sentLast24Hours: account.SendQuota?.SentLast24Hours ?? null,
      maxSendRate: account.SendQuota?.MaxSendRate ?? null,
      bounceRate: latest(byId.get("brate")),
      complaintRate: latest(byId.get("crate")),
      send24h: latest(byId.get("send")),
      bounce24h: latest(byId.get("bounce")),
      complaint24h: latest(byId.get("complaint")),
    };
    return { status: "ok", info };
  } catch (err) {
    apiLogger.warn({ err }, "infra:ses-failed");
    return { status: "error", error: friendlyAwsError(err), info: null };
  }
}

function sesMetric(id: string, name: string, period: number, stat: string): MetricDataQuery {
  return {
    Id: id,
    MetricStat: { Metric: { Namespace: "AWS/SES", MetricName: name }, Period: period, Stat: stat },
    ReturnData: true,
  };
}

async function fetchMetrics(instanceId: string | null): Promise<InfraSnapshot["metrics"]> {
  if (!instanceId) {
    return { status: "unconfigured", instanceId: null, values: [] };
  }
  try {
    const dim = [{ Name: "InstanceId", Value: instanceId }];
    const out = await getCw().send(
      new GetMetricDataCommand({
        StartTime: new Date(Date.now() - 3 * 3600_000),
        EndTime: new Date(),
        ScanBy: "TimestampDescending",
        MetricDataQueries: [
          // All standard EC2 metrics (no detailed-monitoring needed) + CWAgent
          // mem/disk if published. Adding these to the ONE GetMetricData call is
          // ~free (billed per metric, $0.01/1000).
          { Id: "cpu", MetricStat: { Metric: { Namespace: "AWS/EC2", MetricName: "CPUUtilization", Dimensions: dim }, Period: 300, Stat: "Average" }, ReturnData: true },
          { Id: "credit", MetricStat: { Metric: { Namespace: "AWS/EC2", MetricName: "CPUCreditBalance", Dimensions: dim }, Period: 300, Stat: "Average" }, ReturnData: true },
          { Id: "netin", MetricStat: { Metric: { Namespace: "AWS/EC2", MetricName: "NetworkIn", Dimensions: dim }, Period: 300, Stat: "Sum" }, ReturnData: true },
          { Id: "netout", MetricStat: { Metric: { Namespace: "AWS/EC2", MetricName: "NetworkOut", Dimensions: dim }, Period: 300, Stat: "Sum" }, ReturnData: true },
          { Id: "status", MetricStat: { Metric: { Namespace: "AWS/EC2", MetricName: "StatusCheckFailed", Dimensions: dim }, Period: 300, Stat: "Maximum" }, ReturnData: true },
          // CWAgent mem/disk if published. The SEARCH schema must name the
          // dimension keys — '{CWAgent}' alone matches only dimensionless
          // metrics, and ours carry InstanceId (that mismatch rendered "—%").
          // '{CWAgent,InstanceId}' matches exactly the InstanceId-aggregated
          // series (aggregation_dimensions [["InstanceId"]] in the agent config).
          { Id: "mem", Expression: `SEARCH('{CWAgent,InstanceId} MetricName="mem_used_percent" InstanceId="${instanceId}"', 'Average', 300)`, ReturnData: true },
          { Id: "disk", Expression: `SEARCH('{CWAgent,InstanceId} MetricName="disk_used_percent" InstanceId="${instanceId}"', 'Average', 300)`, ReturnData: true },
        ],
      }),
    );
    const byId = new Map((out.MetricDataResults || []).map((r) => [r.Id, r.Values]));
    const mb = (v: number | null): number | null => (v == null ? null : v / 1_000_000);
    const values: MetricValue[] = [
      { label: "CPU", value: latest(byId.get("cpu")), unit: "%" },
      { label: "CPU credits", value: latest(byId.get("credit")), unit: "" },
      { label: "Memory", value: latest(byId.get("mem")), unit: "%" },
      { label: "Disk", value: latest(byId.get("disk")), unit: "%" },
      { label: "Net in", value: mb(latest(byId.get("netin"))), unit: " MB/5m" },
      { label: "Net out", value: mb(latest(byId.get("netout"))), unit: " MB/5m" },
      { label: "Status check", value: latest(byId.get("status")), unit: "" },
    ];
    return { status: "ok", instanceId, values };
  } catch (err) {
    apiLogger.warn({ err }, "infra:metrics-failed");
    return { status: "error", error: friendlyAwsError(err), instanceId, values: [] };
  }
}

async function fetchJobs(): Promise<InfraSnapshot["jobs"]> {
  try {
    // Latest tick per job (DISTINCT ON) + 24h OK/FAILED counts. This is our
    // own Postgres — no AWS cost. Successful ticks live here (not in the
    // debug-skipped SystemLog), so this is the reliable "last good run".
    const latest = await db.$queryRaw<
      Array<{ job: string; startedAt: Date; status: string; durationMs: number; error: string | null }>
    >`SELECT DISTINCT ON (job) job, "startedAt", status::text AS status, "durationMs", error
      FROM "JobRun" ORDER BY job, "startedAt" DESC`;

    const since = new Date(Date.now() - 24 * 3600_000);
    const counts = await db.jobRun.groupBy({
      by: ["job", "status"],
      where: { startedAt: { gte: since } },
      _count: { _all: true },
    });
    const ok = new Map<string, number>();
    const failed = new Map<string, number>();
    for (const c of counts) {
      (c.status === "OK" ? ok : failed).set(c.job, c._count._all);
    }
    const latestByJob = new Map(latest.map((r) => [r.job, r]));

    // Show the FULL expected roster (every configured job), merged with the
    // recorded runs — so a job that's never ticked shows up as "never" rather
    // than being invisible. Any recorded job NOT in the roster is appended
    // (defensive: a job added to the worker but not yet listed).
    const cadence = new Map(EXPECTED_JOBS.map((j) => [j.name, j.cadence]));
    const names = new Set<string>([...cadence.keys(), ...latestByJob.keys()]);
    const rows: JobStatus[] = [...names]
      .map((job) => {
        const r = latestByJob.get(job);
        return {
          job,
          cadence: cadence.get(job) ?? "",
          lastStatus: r ? r.status : null,
          lastRunAt: r ? r.startedAt.toISOString() : null,
          lastDurationMs: r ? r.durationMs : null,
          lastError: r ? r.error : null,
          ok24h: ok.get(job) ?? 0,
          failed24h: failed.get(job) ?? 0,
        };
      })
      .sort((a, b) => a.job.localeCompare(b.job));

    const workerLastSeen = rows.reduce<string | null>(
      (max, r) => (r.lastRunAt && (max == null || r.lastRunAt > max) ? r.lastRunAt : max),
      null,
    );
    return { status: "ok", workerLastSeen, rows };
  } catch (err) {
    apiLogger.warn({ err }, "infra:jobs-failed");
    return { status: "error", error: (err as Error).message, workerLastSeen: null, rows: [] };
  }
}

async function fetchAgentUsage(scope: InfraScope): Promise<InfraSnapshot["agent"]> {
  try {
    const now = Date.now();
    const dayAgo = new Date(now - 24 * 3600_000);
    const weekAgo = new Date(now - 7 * 24 * 3600_000);
    const hourAgo = new Date(now - 3600_000);
    const c = scopedClient(scope);
    // Both tables carry a NOT NULL organizationId, so the plain org filter fits.
    const org = scopeWhere(scope);
    const day = { ...org, startedAt: { gte: dayAgo } };
    const [runs24h, failed24h, turnLimit24h, stuck24h, runs7d, people, tokens, steps, writes24h, approvalsRun24h] =
      await inScope(scope, () =>
        Promise.all([
          c.agentRun.count({ where: day }),
          c.agentRun.count({ where: { ...day, outcome: "ERROR" } }),
          c.agentRun.count({ where: { ...day, outcome: "TURN_LIMIT" } }),
          c.agentRun.count({ where: { ...day, outcome: "RUNNING", startedAt: { gte: dayAgo, lt: hourAgo } } }),
          c.agentRun.count({ where: { ...org, startedAt: { gte: weekAgo } } }),
          c.agentRun.findMany({ where: day, select: { userId: true }, distinct: ["userId"] }),
          c.agentRun.aggregate({
            where: day,
            _sum: { inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheCreationTokens: true },
          }),
          c.agentStep.groupBy({ by: ["outcome"], where: { ...org, createdAt: { gte: dayAgo } }, _count: { _all: true } }),
          c.agentStep.count({ where: { ...org, createdAt: { gte: dayAgo }, write: true, outcome: { in: ["RAN", "ERROR"] } } }),
          c.agentStep.count({ where: { ...org, createdAt: { gte: dayAgo }, approved: true, outcome: { in: ["RAN", "ERROR"] } } }),
        ]),
      );
    const byOutcome = new Map(steps.map((g) => [g.outcome, g._count._all]));
    const sum = tokens._sum;
    return {
      status: "ok",
      info: {
        runs24h,
        failed24h,
        turnLimit24h,
        stuck24h,
        toolCalls24h: [...byOutcome.values()].reduce((n, v) => n + v, 0),
        writes24h,
        refusals24h: byOutcome.get("REFUSED") ?? 0,
        approvalsRequested24h: byOutcome.get("APPROVAL_REQUESTED") ?? 0,
        approvalsRun24h,
        toolErrors24h: (byOutcome.get("ERROR") ?? 0) + (byOutcome.get("UNKNOWN_TOOL") ?? 0),
        people24h: people.length,
        tokens24h:
          (sum.inputTokens ?? 0) + (sum.outputTokens ?? 0) + (sum.cacheReadTokens ?? 0) + (sum.cacheCreationTokens ?? 0),
        runs7d,
      },
    };
  } catch (err) {
    apiLogger.warn({ err }, "infra:agent-failed");
    return { status: "error", error: (err as Error).message, info: null };
  }
}

async function fetchRecentErrors(scope: InfraScope): Promise<InfraSnapshot["recentErrors"]> {
  // SystemLog is NOT policied and has NO organizationId column, so neither the
  // lane nor a filter can scope it, and `SystemLog.message` stores the ENTIRE
  // raw pino line, meaning userId, email, subject, registrationId and error
  // text. On the platform that makes this panel cross-tenant by construction,
  // so a tenant audience gets the boundary stated rather than a silently empty
  // card. Giving SystemLog an org column would let this be scoped properly.
  if (scope.kind === "org") return { status: "operator-only", rows: [] };
  try {
    // Latest error/warn lines across app + worker — our own SystemLog (the
    // same source the /logs page reads). Zero AWS cost.
    const rows = await db.systemLog.findMany({
      where: { level: { in: ["error", "warn"] } },
      orderBy: { timestamp: "desc" },
      take: 15,
      select: { level: true, module: true, message: true, timestamp: true },
    });
    return {
      status: "ok",
      rows: rows.map((r) => ({
        level: r.level,
        module: r.module,
        message: r.message.slice(0, 400),
        at: r.timestamp.toISOString(),
      })),
    };
  } catch (err) {
    apiLogger.warn({ err }, "infra:recent-errors-failed");
    return { status: "error", error: (err as Error).message, rows: [] };
  }
}

// The failures card is an at-3am operational signal, not an archive — only
// failures inside this window surface. Older FAILED rows stay in EmailLog
// (they're audit history on the per-person Email History timelines) but age
// off this dashboard. Added July 22, 2026 after months-old test-era failures
// sat on the card forever.
const EMAIL_FAILURE_WINDOW_DAYS = 7;

async function fetchEmailFailures(scope: InfraScope): Promise<InfraSnapshot["emailFailures"]> {
  try {
    // Recent failed sends — complements the SES aggregate rates with the
    // actual "which email didn't go and why". Our own EmailLog.
    const rows = await inScope(scope, () =>
      scopedClient(scope).emailLog.findMany({
      where: {
        ...scopeWhereWithNullPool(scope),
        status: "FAILED",
        createdAt: { gte: new Date(Date.now() - EMAIL_FAILURE_WINDOW_DAYS * 24 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { to: true, subject: true, errorMessage: true, templateSlug: true, createdAt: true },
      }),
    );
    return {
      status: "ok",
      rows: rows.map((r) => ({
        to: r.to,
        subject: r.subject,
        error: r.errorMessage,
        templateSlug: r.templateSlug,
        at: r.createdAt.toISOString(),
      })),
    };
  } catch (err) {
    apiLogger.warn({ err }, "infra:email-failures-failed");
    return { status: "error", error: (err as Error).message, rows: [] };
  }
}


// ── The four things an operator wants at 3am and could not get ─────────────
// Deploys / SES / alarms / metrics were already here. What was missing was the
// stuff that tells you whether the SYSTEM is actually working: is the database
// up, is the worker alive (as opposed to "did a JobRun row appear at some
// point"), is anything backing up behind a queue, and does a backup exist.

async function fetchDatabase(): Promise<InfraSnapshot["database"]> {
  const start = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return { status: "ok", info: { connected: true, latencyMs: Date.now() - start } };
  } catch (err) {
    apiLogger.error({ err }, "infra:db-ping-failed");
    return {
      status: "error",
      error: (err as Error).message,
      info: { connected: false, latencyMs: null },
    };
  }
}

/**
 * LIVE worker liveness — asks the worker container itself.
 *
 * The existing Jobs card infers the worker's health from JobRun rows, which
 * cannot distinguish "the worker is dead" from "that job isn't due yet". A
 * worker that crashed before the first tick of a slow job looks identical to a
 * healthy one. /worker/health knows the difference: it reports real uptime, and
 * (since the roster fix) EVERY registered job, including the ones that have
 * never ticked.
 */
const WORKER_PROBE_RETRY_DELAY_MS = 2500;

async function probeWorkerOnce(
  url: string,
): Promise<{ ok: true; info: WorkerLive } | { ok: false; error: string; err?: unknown }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500), cache: "no-store" });
    if (!res.ok) return { ok: false, error: `Worker health returned ${res.status}` };
    const body = (await res.json()) as {
      uptimeSeconds?: number;
      gitSha?: string;
      jobs?: WorkerJobLive[];
      staleJobs?: string[];
    };
    return {
      ok: true,
      info: {
        reachable: true,
        uptimeSeconds: body.uptimeSeconds ?? null,
        gitSha: body.gitSha ?? null,
        jobs: body.jobs ?? [],
        staleJobs: body.staleJobs ?? [],
      },
    };
  } catch (err) {
    return { ok: false, error: "Worker unreachable", err };
  }
}

/**
 * Is the background worker alive?
 *
 * Probed TWICE with a short gap, because the single most common cause of a
 * refused connection here is not a dead worker but a deploy: `scripts/deploy.sh`
 * restarts `ea-sys-worker`, and for a couple of seconds port 3099 refuses
 * connections. A one-shot probe landing in that window reported a healthy system
 * as down — noise on the dashboard, and worse, a false CRITICAL in the daily
 * digest, which treats an unreachable worker as the most serious finding there
 * is (nothing background runs without it).
 *
 * A genuinely dead worker fails both probes and is still reported within a few
 * seconds; the retry costs nothing on the happy path (it only runs after a
 * failure) and buys the digest immunity from deploy timing.
 */
async function fetchWorker(): Promise<InfraSnapshot["worker"]> {
  const url = process.env.WORKER_HEALTH_URL || "http://ea-sys-worker:3099/health";

  const first = await probeWorkerOnce(url);
  if (first.ok) return { status: "ok", info: first.info };

  await new Promise((r) => setTimeout(r, WORKER_PROBE_RETRY_DELAY_MS));
  const second = await probeWorkerOnce(url);
  if (second.ok) {
    // Recovered on the retry — almost certainly a restart window. Worth an info
    // line (so a worker that flaps repeatedly is still visible in /logs) but NOT
    // a warn, which would page-adjacent-noise on every single deploy.
    apiLogger.info({ url, firstError: first.error }, "infra:worker-probe-recovered-on-retry");
    return { status: "ok", info: second.info };
  }

  // Failed twice — a real finding, not a config gap. The worker drains every
  // queue in the system.
  apiLogger.warn({ err: second.err, url, attempts: 2 }, "infra:worker-unreachable");
  return {
    status: "error",
    error:
      "Worker unreachable (two attempts) — no background job is running (emails, certificates, webinar sync).",
    info: { reachable: false, uptimeSeconds: null, gitSha: null, jobs: [], staleJobs: [] },
  };
}

/**
 * Queue depths — "is work piling up?".
 *
 * You could always see that a job RAN. You could never see that it was falling
 * behind. A scheduled-emails job that ticks happily every minute while 400
 * emails sit due-and-unsent is green on every existing card.
 *
 * Tenancy (Domain #18): these counts (and fetchEmailFailures/emailsSent24h
 * above) are deliberately ORG-BLIND — this is the SUPER_ADMIN ops view over
 * the whole system. ScheduledEmail + EmailLog are now RLS-swept, so under
 * platform RLS as the app role these reads all go to ZERO — which is the
 * WORST failure mode for this card: a fully stalled queue would report
 * "due 0 / stuck 0 / failed 0", i.e. green. The platform MUST run this
 * surface (like the workers' candidate scans and the email-log-prune job) on
 * a privileged maintenance lane. Documented cross-sweep precondition,
 * MULTI_TENANCY.md §13. No-op concern on master (RLS never enabled there).
 */
async function fetchQueues(scope: InfraScope): Promise<InfraSnapshot["queues"]> {
  try {
    const now = new Date();
    const dayAgo = new Date(Date.now() - 24 * 3600_000);
    const c = scopedClient(scope);
    // ScheduledEmail.organizationId is NOT NULL; CertificateIssueRun's IS
    // nullable, so the two counters take different filters deliberately.
    const org = scopeWhere(scope);
    const orgOrNull = scopeWhereWithNullPool(scope);
    const [emailsDue, emailsStuck, emailsFailed24h, certRunsActive, certRunsFailed24h] =
      await inScope(scope, () =>
        Promise.all([
          c.scheduledEmail.count({ where: { ...org, status: "PENDING", scheduledFor: { lte: now } } }),
          c.scheduledEmail.count({ where: { ...org, status: "PROCESSING" } }),
          c.scheduledEmail.count({ where: { ...org, status: "FAILED", updatedAt: { gte: dayAgo } } }),
          c.certificateIssueRun.count({
            where: { ...orgOrNull, status: { in: ["PENDING", "RENDERING", "SENDING"] } },
          }),
          c.certificateIssueRun.count({ where: { ...orgOrNull, status: "FAILED", triggeredAt: { gte: dayAgo } } }),
        ]),
      );

    const rows: QueueDepth[] = [
      {
        label: "Emails due, unsent",
        value: emailsDue,
        warnAbove: 0,
        hint: "PENDING and past their send time. The worker drains these every minute — anything here means it is not keeping up, or not running.",
      },
      {
        label: "Emails mid-send",
        value: emailsStuck,
        warnAbove: 3,
        hint: "PROCESSING. A couple is normal. A pile means sends are wedging.",
      },
      {
        label: "Email sends failed (24h)",
        value: emailsFailed24h,
        warnAbove: 0,
        hint: "Bulk-email jobs that gave up in the last day.",
      },
      {
        label: "Certificate runs in flight",
        value: certRunsActive,
        warnAbove: 5,
        hint: "Rendering or sending. These are slow by nature; a standing pile is not.",
      },
      {
        label: "Certificate runs failed (24h)",
        value: certRunsFailed24h,
        warnAbove: 0,
        hint: "Attendees who were promised a certificate and did not get one.",
      },
    ];
    return { status: "ok", rows };
  } catch (err) {
    apiLogger.warn({ err }, "infra:queues-failed");
    return { status: "error", error: (err as Error).message, rows: [] };
  }
}

/**
 * Last DR backup — the classic "the backup that wasn't".
 *
 * dr-pg-dump.sh emails on failure, but that only fires if the script RUNS and
 * fails. If the crontab is lost (box rebuild, user change, the DR failover the
 * whole thing exists for), backups stop silently and you discover it at restore
 * time, which is the worst possible moment. Reading the newest object's age
 * turns "no news" into an actual signal.
 *
 * Exported for tests only — production callers go through getInfraSnapshot().
 */
export async function fetchBackup(): Promise<InfraSnapshot["backup"]> {
  try {
    // The keys are db/{YYYY}/{MM}/{DD-HH}-mumbai.dump — date-shaped, so the
    // FULL paginated listing matters (see listAllObjects).
    const objects = (await listAllObjects(DR_PREFIX)).filter((o) => o.Key && o.LastModified);
    if (objects.length === 0) {
      return {
        status: "error",
        error: `No database backups found in s3://${DR_BUCKET}/${DR_PREFIX}`,
        info: { latestKey: null, latestAt: null, ageHours: null, stale: true, bucket: DR_BUCKET },
      };
    }
    const newest = objects.reduce((a, b) =>
      (a.LastModified as Date) > (b.LastModified as Date) ? a : b,
    );
    const at = newest.LastModified as Date;
    const ageHours = (Date.now() - at.getTime()) / 3600_000;
    return {
      status: "ok",
      info: {
        latestKey: newest.Key ?? null,
        latestAt: at.toISOString(),
        ageHours,
        stale: ageHours > BACKUP_STALE_HOURS,
        bucket: DR_BUCKET,
      },
    };
  } catch (err) {
    apiLogger.warn({ err }, "infra:backup-check-failed");
    return { status: "error", error: friendlyAwsError(err), info: null };
  }
}

async function fetchAlerts(): Promise<InfraSnapshot["alerts"]> {
  try {
    const silencedUntil = await getAlertSilence();
    return { status: "ok", info: { silencedUntil: silencedUntil?.toISOString() ?? null } };
  } catch (err) {
    apiLogger.warn({ err }, "infra:alert-silence-failed");
    return { status: "error", error: (err as Error).message, info: null };
  }
}


/**
 * Product heartbeat — "is the system doing its JOB?"
 *
 * Everything else on this page measures the machine. None of it would notice the
 * failure mode that actually matters: the box is green, the worker is ticking,
 * CPU is 4% — and nobody has been able to register for eleven hours because a
 * Stripe key expired. Zero registrations during a live event is an outage that
 * no infra metric can see.
 */
async function fetchHeartbeat(scope: InfraScope): Promise<InfraSnapshot["heartbeat"]> {
  try {
    const now = new Date();
    const dayAgo = new Date(Date.now() - 24 * 3600_000);
    const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000);
    const weekAhead = new Date(Date.now() + 7 * 24 * 3600_000);

    const c = scopedClient(scope);
    // Everything counted here except Event has a NULLABLE organizationId.
    const orgOrNull = scopeWhereWithNullPool(scope);
    const org = scopeWhere(scope);
    const [registrations24h, registrations7d, payments24h, checkIns24h, abstracts24h, emailsSent24h, liveEvents, nextEvent] =
      await inScope(scope, () =>
        Promise.all([
          c.registration.count({ where: { ...orgOrNull, createdAt: { gte: dayAgo } } }),
          c.registration.count({ where: { ...orgOrNull, createdAt: { gte: weekAgo } } }),
          c.payment.count({ where: { ...orgOrNull, createdAt: { gte: dayAgo }, status: "PAID" } }),
          c.registration.count({ where: { ...orgOrNull, checkedInAt: { gte: dayAgo } } }),
          c.abstract.count({ where: { ...orgOrNull, createdAt: { gte: dayAgo } } }),
          c.emailLog.count({ where: { ...orgOrNull, createdAt: { gte: dayAgo }, status: "SENT" } }),
          // An event running RIGHT NOW is the difference between "fix it tomorrow"
          // and "fix it in the next ten minutes". On the scoped client like the
          // counts beside it (Event RLS step 2): the platform view is across
          // tenants and has no lane, so on the plain client a policy on Event
          // would answer "no live events" for good.
          c.event.count({
            where: { ...org, startDate: { lte: now }, endDate: { gte: now }, status: "PUBLISHED" },
          }),
          c.event.findFirst({
            where: { ...org, startDate: { gte: now, lte: weekAhead }, status: "PUBLISHED" },
            orderBy: { startDate: "asc" },
            select: { name: true, startDate: true },
          }),
        ]),
      );

    return {
      status: "ok",
      info: {
        registrations24h,
        registrations7d,
        payments24h,
        checkIns24h,
        abstracts24h,
        emailsSent24h,
        liveEvents,
        nextEventName: nextEvent?.name ?? null,
        nextEventStartsAt: nextEvent?.startDate.toISOString() ?? null,
      },
    };
  } catch (err) {
    apiLogger.warn({ err }, "infra:heartbeat-failed");
    return { status: "error", error: (err as Error).message, info: null };
  }
}

/**
 * Error rate over the last 24h, bucketed hourly.
 *
 * A list of the 15 most recent errors tells you what is broken. It does not tell
 * you whether this is normal. A shape does: a flat line with a cliff at 14:00 is
 * a deploy; a rising ramp is a leak; a spike at 02:00 is a cron.
 */
async function fetchErrorTrend(scope: InfraScope): Promise<InfraSnapshot["errorTrend"]> {
  // Same reason as fetchRecentErrors: SystemLog cannot be scoped.
  if (scope.kind === "org") return { status: "operator-only", buckets: [] };
  try {
    const rows = await db.$queryRaw<Array<{ hour: Date; level: string; count: bigint }>>`
      SELECT date_trunc('hour', "timestamp") AS hour, level, COUNT(*) AS count
        FROM "SystemLog"
       WHERE "timestamp" >= now() - interval '24 hours'
         AND level IN ('error', 'warn')
       GROUP BY 1, 2
       ORDER BY 1
    `;
    const byHour = new Map<string, ErrorTrendBucket>();
    // Seed all 24 hours so a gap reads as "zero", not as "missing".
    for (let i = 23; i >= 0; i--) {
      const d = new Date(Date.now() - i * 3600_000);
      d.setMinutes(0, 0, 0);
      byHour.set(d.toISOString(), { hour: d.toISOString(), errors: 0, warns: 0 });
    }
    for (const r of rows) {
      const key = new Date(r.hour).toISOString();
      const b = byHour.get(key);
      if (!b) continue;
      if (r.level === "error") b.errors = Number(r.count);
      else b.warns = Number(r.count);
    }
    return { status: "ok", buckets: [...byHour.values()] };
  } catch (err) {
    apiLogger.warn({ err }, "infra:error-trend-failed");
    return { status: "error", error: (err as Error).message, buckets: [] };
  }
}

/**
 * Abuse / auth signals. Cheap, and the only place a brute-force attempt or a
 * client hammering the API would ever surface on this page.
 */
async function fetchAbuse(scope: InfraScope): Promise<InfraSnapshot["abuse"]> {
  // Same reason as fetchRecentErrors: SystemLog cannot be scoped.
  if (scope.kind === "org") return { status: "operator-only", rows: [] };
  try {
    const dayAgo = new Date(Date.now() - 24 * 3600_000);
    // Substrings match the codebase's REAL log-message taxonomy (Aug 4, 2026
    // — the originals counted "invalid-credentials"/"forbidden", strings our
    // messages never contain, so two of three counters were structurally 0):
    //  - every rate-limit rejection logs `<route>:rate-limited` (the
    //    rateLimited() helper + the hand-rolled sites);
    //  - failed logins log `auth:login-bad-password` / `auth:login-unknown-email`
    //    / `auth:login-throttled` (src/lib/auth.ts authorize());
    //  - 403s log with `-denied` / `-refused` suffixes (auth-guard:write-denied,
    //    *:event-access-denied, *:role-refused, …).
    const [rateLimited, authFailures, forbidden] = await Promise.all([
      db.systemLog.count({ where: { timestamp: { gte: dayAgo }, message: { contains: "rate-limited", mode: "insensitive" } } }),
      db.systemLog.count({
        where: {
          timestamp: { gte: dayAgo },
          OR: [
            { message: { contains: "auth:login-bad-password" } },
            { message: { contains: "auth:login-unknown-email" } },
            { message: { contains: "auth:login-throttled" } },
          ],
        },
      }),
      db.systemLog.count({
        where: {
          timestamp: { gte: dayAgo },
          OR: [
            { message: { contains: "-denied", mode: "insensitive" } },
            { message: { contains: "-refused", mode: "insensitive" } },
            { message: { contains: "forbidden", mode: "insensitive" } },
          ],
        },
      }),
    ]);
    return {
      status: "ok",
      rows: [
        { label: "Rate-limited requests", value: rateLimited, hint: "Someone (or something) is hitting a limit. A few is normal; hundreds is a client in a retry loop or an attack." },
        { label: "Failed logins", value: authFailures, hint: "A spike is a brute-force attempt." },
        { label: "Forbidden (403)", value: forbidden, hint: "Someone is reaching for things they are not allowed to have." },
      ],
    };
  } catch (err) {
    apiLogger.warn({ err }, "infra:abuse-failed");
    return { status: "error", error: (err as Error).message, rows: [] };
  }
}

/**
 * The FULL disaster-recovery picture, not just the database.
 *
 * Three independent streams land in the Singapore bucket — the Postgres dump,
 * the uploads mirror, and the .env. A restore needs all three. Checking only the
 * database dump would let you believe you were covered while the uploads mirror
 * had been dead for a month, and you would discover it while restoring.
 *
 * Freshness is the newest object's LastModified under the prefix — correct for
 * db/ and env/ whose crons write a NEW object every run. The uploads mirror is
 * an hourly `aws s3 sync`, which only writes when a local file actually
 * CHANGED — so its newest object measures "time since someone last uploaded",
 * not "time since the sync last ran", and a quiet stretch > staleAfterHours
 * false-alarmed while the cron was healthy (2026-07-17). The cron therefore
 * also writes a heartbeat object after every successful sync, and the uploads
 * row ages off the HEARTBEAT when one exists, falling back to the newest
 * uploads/ object only when there is none (pre-crontab-change = exactly the
 * old behavior).
 *
 * That fallback used to be "whichever is newer", which had a hole: a single
 * recent upload made the row look fresh while no run had completed cleanly for
 * 40 hours (2026-09-16 — one 9.5MB object failing on s3:GetObjectTagging made
 * `aws s3 sync` exit non-zero every hour, so the `&&` never wrote the
 * heartbeat, while every smaller file kept mirroring). The heartbeat answers
 * "did it finish", which is the question; a landed object cannot. Both
 * timestamps are returned so the alert can say WHICH of the two is wrong —
 * see describeDrStaleness() in ./dr-staleness.ts. Triage runbook:
 * infra/dr/README.md §"Triage: Uploads mirror stale".
 *
 * Exported for tests only — production callers go through getInfraSnapshot().
 */
export async function fetchDr(): Promise<InfraSnapshot["dr"]> {
  const streams: { label: string; prefix: string; staleAfterHours: number; heartbeatKey?: string }[] = [
    { label: "Database dump", prefix: "db/", staleAfterHours: 18 },
    { label: "Uploads mirror", prefix: "uploads/", staleAfterHours: 3, heartbeatKey: "heartbeats/uploads-mirror" },
    { label: "Env file", prefix: "env/", staleAfterHours: 30 },
  ];
  try {
    const rows = await Promise.all(
      streams.map(async (st) => {
        const [listed, heartbeatAt] = await Promise.all([
          listObjectsBounded(getS3(), DR_BUCKET, st.prefix),
          st.heartbeatKey ? fetchDrHeartbeat(st.heartbeatKey) : Promise.resolve(null),
        ]);
        const contents = listed.objects;
        const objects = contents.filter((o) => o.LastModified);
        const newestObjectAt = objects.length
          ? (objects.reduce((a, b) => ((a.LastModified as Date) > (b.LastModified as Date) ? a : b)).LastModified as Date)
          : null;
        // The heartbeat wins WHEN IT EXISTS: it says the sync completed, which
        // a newly-landed object cannot. Taking the newer of the two let one
        // recent upload mask a sync that had been failing for 40h (Sep 16).
        const at = heartbeatAt ?? newestObjectAt;
        if (!at) {
          return { label: st.label, prefix: st.prefix, latestAt: null, ageHours: null, staleAfterHours: st.staleAfterHours, stale: true, objectCount: contents.length, listingTruncated: listed.truncated, heartbeatAt: null, newestObjectAt: null };
        }
        const ageHours = (Date.now() - at.getTime()) / 3600_000;
        return {
          label: st.label,
          prefix: st.prefix,
          latestAt: at.toISOString(),
          ageHours,
          staleAfterHours: st.staleAfterHours,
          stale: ageHours > st.staleAfterHours,
          objectCount: contents.length,
          listingTruncated: listed.truncated,
          heartbeatAt: heartbeatAt ? heartbeatAt.toISOString() : null,
          newestObjectAt: newestObjectAt ? newestObjectAt.toISOString() : null,
        };
      }),
    );
    return { status: "ok", rows };
  } catch (err) {
    apiLogger.warn({ err }, "infra:dr-failed");
    return { status: "error", error: friendlyAwsError(err), rows: [] };
  }
}

/**
 * LastModified of a DR heartbeat object, or null when it doesn't exist yet —
 * a missing heartbeat is the expected state until the crontab change that
 * writes it lands, so 404 is not an error (the caller falls back to the
 * newest-object age). Anything else (IAM, KMS, network) logs and degrades to
 * null rather than failing the whole DR card.
 *
 * Exported for tests only.
 */
export async function fetchDrHeartbeat(key: string): Promise<Date | null> {
  try {
    const head = await getS3().send(new HeadObjectCommand({ Bucket: DR_BUCKET, Key: key }));
    return head.LastModified ?? null;
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === "NotFound" || name === "NoSuchKey" || (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
      return null;
    }
    apiLogger.warn({ err, key }, "infra:dr-heartbeat-failed");
    return null;
  }
}

// ── DR backups browser (/admin/backups, Sep 11 2026) ──────────────────
/**
 * The Singapore streams an operator may want to SEE without the AWS console:
 * `uploads/` (the hourly mirror of the uploads bucket, list only: per-file
 * recovery is the runbook's job) and `env/` (the daily .env snapshot, list
 * only: it holds every secret, so it never leaves through a web page). `db/`
 * (the hourly pg_dump) stays a listable kind for the lister, but the page no
 * longer shows or downloads dumps (owner decision, Sep 11, 2026: a dump is a
 * PG17 archive that needs a restore to read, and a restore is the runbook on
 * a scratch database anyway); its freshness still shows through fetchDr().
 * Owner scope (Sep 11, 2026): the last three days only, never the whole
 * 30-day retention.
 */
export const DR_BACKUP_PREFIXES = { db: "db/", uploads: "uploads/", env: "env/" } as const;
export type DrBackupKind = keyof typeof DR_BACKUP_PREFIXES;
/** The window the backups page shows: 3 env snapshots and whatever the mirror wrote. */
export const DR_BACKUPS_WINDOW_HOURS = 72;

export interface DrBackupObject {
  key: string;
  sizeBytes: number;
  /** ISO instant the object was written. */
  lastModified: string;
}
export interface DrBackupListing {
  status: SourceStatus;
  error?: string;
  bucket: string;
  prefix: string;
  windowHours: number;
  /** Objects written inside the window, newest first. */
  objects: DrBackupObject[];
  /** Everything under the prefix, so the page can say "72 of 750". */
  totalObjects: number;
  /** True when the bounded listing hit its page cap, so the counts are floors. */
  truncated: boolean;
}

export function isDrBackupKind(v: unknown): v is DrBackupKind {
  return v === "db" || v === "uploads" || v === "env";
}

/** The DR bucket's S3 client and name, for the mirror-archive worker. */
export function getDrS3(): S3Client {
  return getS3();
}
export const DR_BUCKET_NAME = DR_BUCKET;
/** The uploads mirror lives under this prefix in the DR bucket. */
export const DR_MIRROR_PREFIX = "uploads/";
/** Where the mirror-archive worker writes its zips. */
export const MIRROR_ARCHIVE_PREFIX = "mirror-archives/";

/** Every object under a prefix (bounded), for the archive builder. */
export async function listDrPrefix(prefix: string): Promise<{ objects: { key: string; sizeBytes: number }[]; truncated: boolean }> {
  const listed = await listObjectsBounded(getS3(), DR_BUCKET, prefix);
  return {
    objects: listed.objects
      .filter((o): o is ListedObject & { Key: string } => typeof o.Key === "string" && o.Key !== prefix)
      .map((o) => ({ key: o.Key, sizeBytes: o.Size ?? 0 })),
    truncated: listed.truncated,
  };
}

/**
 * The ONE shape a download link may be minted for: a mirror archive exactly
 * as the worker writes it (mirror-archives/*.zip). Anything else (a database
 * dump, an env snapshot, a heartbeat, a traversal attempt, an arbitrary object
 * name) is refused BEFORE it reaches the presigner, so the download route can
 * never be turned into a general "sign me any object in the bucket" endpoint.
 * Dumps were downloadable here for one day (Sep 11, 2026) and then removed by
 * owner decision; a dump leaves the bucket only through the runbook.
 */
const MIRROR_ARCHIVE_KEY_RE = /^mirror-archives\/[0-9A-Za-z_-]+\.zip$/;
export function isMirrorArchiveKey(key: string): boolean {
  return MIRROR_ARCHIVE_KEY_RE.test(key);
}

function compareDescending(a: string, b: string): number {
  if (a < b) return 1;
  if (a > b) return -1;
  return 0;
}

/**
 * Objects written under a stream's prefix in the last DR_BACKUPS_WINDOW_HOURS,
 * newest first, plus the prefix's total so the page can say how much it is
 * not showing. Exported for the route and its tests; `now` is injectable for
 * the tests only.
 */
export async function listDrBackups(kind: DrBackupKind, now: number = Date.now()): Promise<DrBackupListing> {
  const prefix = DR_BACKUP_PREFIXES[kind];
  const windowHours = DR_BACKUPS_WINDOW_HOURS;
  const base = { bucket: DR_BUCKET, prefix, windowHours };
  try {
    const listed = await listObjectsBounded(getS3(), DR_BUCKET, prefix);
    const all = listed.objects.filter(
      (o): o is ListedObject & { Key: string } => typeof o.Key === "string" && o.Key !== prefix,
    );
    const since = now - windowHours * 3600_000;
    const objects = all
      .filter((o) => o.LastModified !== undefined && o.LastModified.getTime() >= since)
      .map((o) => ({
        key: o.Key,
        sizeBytes: o.Size ?? 0,
        lastModified: (o.LastModified as Date).toISOString(),
      }))
      .sort((a, b) => compareDescending(a.lastModified, b.lastModified));
    return { status: "ok", ...base, objects, totalObjects: all.length, truncated: listed.truncated };
  } catch (err) {
    apiLogger.warn({ err, prefix }, "infra:dr-backups-list-failed");
    return { status: "error", error: friendlyAwsError(err), ...base, objects: [], totalObjects: 0, truncated: false };
  }
}

/** How long a minted download link stays valid. Enough to click, not to share. */
export const DR_DOWNLOAD_LINK_SECONDS = 300;

/**
 * A presigned S3 GET for one mirror archive: the bytes go straight from S3 to
 * the operator's browser and never pass through the box. The key guard is
 * repeated here so a future caller cannot skip it.
 */
export async function presignDrBackupDownload(key: string): Promise<string> {
  if (!isMirrorArchiveKey(key)) throw new Error("Refusing to presign a key that is not a downloadable backup");
  const filename = key.slice(key.lastIndexOf("/") + 1);
  return getSignedUrl(
    getS3(),
    new GetObjectCommand({
      Bucket: DR_BUCKET,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${filename}"`,
    }),
    { expiresIn: DR_DOWNLOAD_LINK_SECONDS },
  );
}

// ── Uploads storage ────────────────────────────────────────────────
/**
 * The S3 bucket behind /uploads (MAINT-002, Sep 7 2026), read three ways.
 *
 *  1. Our own inventory: a bounded ListObjectsV2 of the live bucket. Exact and
 *     immediate, which S3's own storage metrics are not (they publish once a
 *     day and lag up to 48h), so the card shows both and says which is which.
 *  2. CloudWatch: BucketSizeBytes / NumberOfObjects (free) and, once request
 *     metrics are enabled on the bucket (a paid per-bucket toggle), requests,
 *     4xx, 5xx and first-byte latency. Absent datapoints read as "not enabled",
 *     never as zero traffic.
 *  3. Configuration: versioning, encryption, public-access block, lifecycle,
 *     access logging, request metrics. Each check reads one API and degrades on
 *     its own to `ok: null` ("could not read"). A missing IAM action must never
 *     render as a green tick, so null is reported as unchecked, not as a pass.
 *
 * Everything but the inventory is failure-isolated: a denied config read or a
 * missing datapoint leaves the numbers standing. The inventory is the one thing
 * the card cannot do without, so its failure is the card's.
 *
 * Exported for tests only; production callers go through getInfraSnapshot().
 */
/** Objects older than this had several hourly mirror runs to be copied; a mirror short of them is missing data, not lagging. */
const MIRROR_GRACE_HOURS = 3;

function uploadsConfig() {
  return {
    provider: (process.env.STORAGE_PROVIDER || "local") as UploadsStorage["provider"],
    bucket: process.env.S3_UPLOADS_BUCKET || null,
    region: process.env.S3_UPLOADS_REGION || process.env.AWS_REGION || REGION,
    filterId: process.env.S3_UPLOADS_METRICS_FILTER_ID || "EntireBucket",
  };
}

function errName(err: unknown): string {
  return (err as { name?: string })?.name || "";
}
function unreadable(err: unknown): string {
  const msg = (err as { message?: string })?.message || String(err);
  if (errName(err) === "AccessDenied" || /AccessDenied|not authorized/i.test(msg)) {
    return "not readable: the instance role lacks this read action (docs/INFRA_OPS.md)";
  }
  return `not readable: ${msg}`;
}

async function fetchUploadsInventory(s3: S3Client, bucket: string) {
  const { objects, truncated } = await listObjectsBounded(s3, bucket, "");
  const graceCutoff = Date.now() - MIRROR_GRACE_HOURS * 3600_000;
  const byPrefix = new Map<string, UploadsPrefixRow>();
  let totalBytes = 0;
  let olderThanGrace = 0;
  let newest: ListedObject | null = null;
  for (const o of objects) {
    const size = o.Size ?? 0;
    totalBytes += size;
    const key = o.Key ?? "";
    const seg = key.includes("/") ? key.slice(0, key.indexOf("/")) : "(root)";
    const row = byPrefix.get(seg) ?? { prefix: seg, objects: 0, bytes: 0 };
    row.objects += 1;
    row.bytes += size;
    byPrefix.set(seg, row);
    if (o.LastModified) {
      if (!newest || o.LastModified > (newest.LastModified as Date)) newest = o;
      if (o.LastModified.getTime() < graceCutoff) olderThanGrace += 1;
    }
  }
  return {
    objectCount: objects.length,
    totalBytes,
    objectsOlderThanGrace: olderThanGrace,
    inventoryTruncated: truncated,
    newestKey: newest?.Key ?? null,
    newestAt: newest?.LastModified?.toISOString() ?? null,
    byPrefix: [...byPrefix.values()].sort((a, b) => b.bytes - a.bytes),
  };
}

/** Noncurrent versions + delete markers: what versioning is costing, bounded like every listing here. */
async function fetchUploadsVersions(s3: S3Client, bucket: string): Promise<UploadsStorage["versions"]> {
  try {
    let noncurrentCount = 0;
    let noncurrentBytes = 0;
    let deleteMarkers = 0;
    let keyMarker: string | undefined;
    let versionIdMarker: string | undefined;
    for (let page = 0; page < LIST_MAX_PAGES; page++) {
      const out = await s3.send(
        new ListObjectVersionsCommand({ Bucket: bucket, MaxKeys: 1000, KeyMarker: keyMarker, VersionIdMarker: versionIdMarker }),
      );
      for (const v of out.Versions ?? []) {
        if (v.IsLatest) continue;
        noncurrentCount += 1;
        noncurrentBytes += v.Size ?? 0;
      }
      deleteMarkers += (out.DeleteMarkers ?? []).length;
      if (!out.IsTruncated) return { noncurrentCount, noncurrentBytes, deleteMarkers, truncated: false };
      keyMarker = out.NextKeyMarker;
      versionIdMarker = out.NextVersionIdMarker;
    }
    apiLogger.warn({ bucket, pages: LIST_MAX_PAGES }, "infra:uploads-versions-truncated");
    return { noncurrentCount, noncurrentBytes, deleteMarkers, truncated: true };
  } catch (err) {
    apiLogger.warn({ err, bucket }, "infra:uploads-versions-failed");
    return null;
  }
}

type MetricSeries = { Timestamps?: Date[]; Values?: number[] } | undefined;
function sumWithin(r: MetricSeries, since: number): number | null {
  if (!r?.Values?.length) return null;
  let sum = 0;
  r.Values.forEach((v, i) => {
    const t = r.Timestamps?.[i];
    if (t && t.getTime() >= since && v != null && !Number.isNaN(v)) sum += v;
  });
  return sum;
}
function avgWithin(r: MetricSeries, since: number): number | null {
  if (!r?.Values?.length) return null;
  let sum = 0;
  let n = 0;
  r.Values.forEach((v, i) => {
    const t = r.Timestamps?.[i];
    if (t && t.getTime() >= since && v != null && !Number.isNaN(v)) {
      sum += v;
      n += 1;
    }
  });
  return n ? sum / n : null;
}

/** One GetMetricData call for the daily storage metrics and the 24h request metrics. */
async function fetchUploadsCloudWatch(
  bucket: string,
  filterId: string,
): Promise<{ cloudwatch: UploadsStorage["cloudwatch"]; requests: UploadsRequestMetrics }> {
  const empty: UploadsRequestMetrics = { enabled: false, filterId, all: null, get: null, put: null, errors4xx: null, errors5xx: null, firstByteMs: null };
  try {
    const now = Date.now();
    const storageDims = (storageType: string) => [
      { Name: "BucketName", Value: bucket },
      { Name: "StorageType", Value: storageType },
    ];
    const requestDims = [
      { Name: "BucketName", Value: bucket },
      { Name: "FilterId", Value: filterId },
    ];
    const req = (id: string, name: string, stat: "Sum" | "Average") => ({
      Id: id,
      MetricStat: { Metric: { Namespace: "AWS/S3", MetricName: name, Dimensions: requestDims }, Period: 3600, Stat: stat },
      ReturnData: true,
    });
    const out = await getCw().send(
      new GetMetricDataCommand({
        StartTime: new Date(now - 3 * 86400_000),
        EndTime: new Date(now),
        ScanBy: "TimestampDescending",
        MetricDataQueries: [
          { Id: "size", MetricStat: { Metric: { Namespace: "AWS/S3", MetricName: "BucketSizeBytes", Dimensions: storageDims("StandardStorage") }, Period: 86400, Stat: "Average" }, ReturnData: true },
          { Id: "count", MetricStat: { Metric: { Namespace: "AWS/S3", MetricName: "NumberOfObjects", Dimensions: storageDims("AllStorageTypes") }, Period: 86400, Stat: "Average" }, ReturnData: true },
          req("reqAll", "AllRequests", "Sum"),
          req("reqGet", "GetRequests", "Sum"),
          req("reqPut", "PutRequests", "Sum"),
          req("req4xx", "4xxErrors", "Sum"),
          req("req5xx", "5xxErrors", "Sum"),
          req("reqFbl", "FirstByteLatency", "Average"),
        ],
      }),
    );
    const byId = new Map((out.MetricDataResults || []).map((r) => [r.Id, r]));
    const size = byId.get("size");
    const since24h = now - 86400_000;
    const all = byId.get("reqAll");
    // Request metrics exist only after the owner enables them on the bucket; a
    // series with no datapoints at all in 3 days means "not enabled", and
    // saying "0 requests" there would be a lie.
    const enabled = Boolean(all?.Values?.length);
    return {
      cloudwatch: {
        sizeBytes: latest(size?.Values),
        objectCount: latest(byId.get("count")?.Values),
        asOf: size?.Timestamps?.[0]?.toISOString() ?? null,
      },
      requests: enabled
        ? {
            enabled,
            filterId,
            all: sumWithin(all, since24h),
            get: sumWithin(byId.get("reqGet"), since24h),
            put: sumWithin(byId.get("reqPut"), since24h),
            errors4xx: sumWithin(byId.get("req4xx"), since24h) ?? 0,
            errors5xx: sumWithin(byId.get("req5xx"), since24h) ?? 0,
            firstByteMs: avgWithin(byId.get("reqFbl"), since24h),
          }
        : empty,
    };
  } catch (err) {
    apiLogger.warn({ err, bucket }, "infra:uploads-cloudwatch-failed");
    return { cloudwatch: { sizeBytes: null, objectCount: null, asOf: null }, requests: empty };
  }
}

async function check(
  label: string,
  severity: UploadsCheck["severity"],
  read: () => Promise<{ ok: boolean; detail: string }>,
): Promise<UploadsCheck> {
  try {
    return { label, severity, ...(await read()) };
  } catch (err) {
    apiLogger.warn({ err, label }, "infra:uploads-check-unreadable");
    return { label, severity, ok: null, detail: unreadable(err) };
  }
}

type LoggingConfig =
  | { enabled: true; targetBucket: string; targetPrefix: string; partitioned: boolean }
  | { enabled: false }
  | { enabled: null; error: string };

async function readLogging(s3: S3Client, bucket: string): Promise<LoggingConfig> {
  try {
    const out = await s3.send(new GetBucketLoggingCommand({ Bucket: bucket }));
    const le = out.LoggingEnabled;
    if (!le?.TargetBucket) return { enabled: false };
    return {
      enabled: true,
      targetBucket: le.TargetBucket,
      targetPrefix: le.TargetPrefix ?? "",
      partitioned: Boolean(le.TargetObjectKeyFormat?.PartitionedPrefix),
    };
  } catch (err) {
    apiLogger.warn({ err, bucket }, "infra:uploads-logging-unreadable");
    return { enabled: null, error: unreadable(err) };
  }
}

function accessLoggingCheck(logging: LoggingConfig): UploadsCheck {
  if (logging.enabled === null) return { label: "Access logging", severity: "warn", ok: null, detail: logging.error };
  if (logging.enabled) return { label: "Access logging", severity: "warn", ok: true, detail: `On, to ${logging.targetBucket}/${logging.targetPrefix}` };
  return { label: "Access logging", severity: "warn", ok: false, detail: "Off: no per-request record of who fetched which file" };
}

async function fetchUploadsChecks(s3: S3Client, bucket: string, logging: LoggingConfig): Promise<UploadsCheck[]> {
  const loggingCheck = accessLoggingCheck(logging);
  return Promise.all([
    check("Versioning", "critical", async () => {
      const out = await s3.send(new GetBucketVersioningCommand({ Bucket: bucket }));
      const ok = out.Status === "Enabled";
      return { ok, detail: ok ? "Enabled" : "Off: an overwrite or delete cannot be undone" };
    }),
    check("Encryption", "critical", async () => {
      const out = await s3.send(new GetBucketEncryptionCommand({ Bucket: bucket }));
      const rule = out.ServerSideEncryptionConfiguration?.Rules?.[0]?.ApplyServerSideEncryptionByDefault;
      const ok = rule?.SSEAlgorithm === "aws:kms" && Boolean(rule?.KMSMasterKeyID);
      const keyTail = rule?.KMSMasterKeyID?.split("/").pop() ?? "";
      return { ok, detail: ok ? `SSE-KMS, customer key …${keyTail.slice(-8)}` : `Default is ${rule?.SSEAlgorithm ?? "none"}, not a customer-managed KMS key` };
    }),
    check("Bucket Key", "info", async () => {
      const out = await s3.send(new GetBucketEncryptionCommand({ Bucket: bucket }));
      const ok = out.ServerSideEncryptionConfiguration?.Rules?.[0]?.BucketKeyEnabled === true;
      return { ok, detail: ok ? "On" : "Off: every object costs a KMS call; enabling it is a console toggle" };
    }),
    check("Block public access", "critical", async () => {
      const out = await s3.send(new GetPublicAccessBlockCommand({ Bucket: bucket }));
      const c = out.PublicAccessBlockConfiguration;
      const ok = Boolean(c?.BlockPublicAcls && c?.IgnorePublicAcls && c?.BlockPublicPolicy && c?.RestrictPublicBuckets);
      return { ok, detail: ok ? "All four settings on" : "Not fully blocked: a policy or ACL could expose objects" };
    }),
    check("Lifecycle", "warn", async () => {
      try {
        const out = await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
        const ok = (out.Rules ?? []).some(
          (r) => r.Status === "Enabled" && (r.NoncurrentVersionExpiration || (r.NoncurrentVersionTransitions ?? []).length > 0),
        );
        return { ok, detail: ok ? "Noncurrent versions are expired or tiered" : "No rule for noncurrent versions: overwritten files are kept at full price forever" };
      } catch (err) {
        if (errName(err) === "NoSuchLifecycleConfiguration") {
          return { ok: false, detail: "No lifecycle rule: overwritten and deleted versions are kept at full price forever" };
        }
        throw err;
      }
    }),
    check("Request metrics", "info", async () => {
      const out = await s3.send(new ListBucketMetricsConfigurationsCommand({ Bucket: bucket }));
      const ids = (out.MetricsConfigurationList ?? []).map((m) => m.Id).filter(Boolean);
      const ok = ids.length > 0;
      return { ok, detail: ok ? `On (${ids.join(", ")})` : "Off: requests, 4xx/5xx and latency are not published" };
    }),
    Promise.resolve(loggingCheck),
  ]);
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
async function listCommonPrefixes(s3: S3Client, bucket: string, prefix: string): Promise<string[]> {
  const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, Delimiter: "/", MaxKeys: 1000 }));
  return (out.CommonPrefixes ?? []).map((c) => c.Prefix).filter((p): p is string => Boolean(p));
}

/**
 * Newest access log and the 24h count, read WITHOUT walking the log bucket's
 * history. Access logs are date-named, so a simple prefix lists from
 * "two days ago" with StartAfter, and a partitioned prefix
 * (account/region/bucket/YYYY/MM/DD/) is walked one level at a time down to
 * today's and yesterday's folders. A warehouse that keeps logs forever must not
 * make this card slower every month.
 */
async function fetchUploadsAccessLogs(s3: S3Client, logging: LoggingConfig): Promise<UploadsAccessLogs> {
  if (logging.enabled === null) {
    return { enabled: null, targetBucket: null, targetPrefix: null, partitioned: false, newestLogAt: null, logObjects24h: null, error: logging.error };
  }
  if (!logging.enabled) {
    return { enabled: false, targetBucket: null, targetPrefix: null, partitioned: false, newestLogAt: null, logObjects24h: null };
  }
  const base = { enabled: true as const, targetBucket: logging.targetBucket, targetPrefix: logging.targetPrefix, partitioned: logging.partitioned };
  try {
    const now = Date.now();
    const dayPrefixes: string[] = [];
    let startAfter: string | undefined;
    if (logging.partitioned) {
      // {prefix}{account}/{region}/{bucket}/{YYYY}/{MM}/{DD}/
      let level = [logging.targetPrefix];
      for (let depth = 0; depth < 3; depth++) {
        const next: string[] = [];
        for (const p of level) next.push(...(await listCommonPrefixes(s3, logging.targetBucket, p)));
        level = next;
      }
      for (const p of level) {
        for (const d of [new Date(now), new Date(now - 86400_000)]) {
          dayPrefixes.push(`${p}${ymd(d).replace(/-/g, "/")}/`);
        }
      }
    } else {
      dayPrefixes.push(logging.targetPrefix);
      startAfter = `${logging.targetPrefix}${ymd(new Date(now - 2 * 86400_000))}`;
    }
    let newest: Date | null = null;
    let count24h = 0;
    for (const p of dayPrefixes) {
      const { objects } = await listObjectsBounded(s3, logging.targetBucket, p, startAfter);
      for (const o of objects) {
        if (!o.LastModified) continue;
        if (!newest || o.LastModified > newest) newest = o.LastModified;
        if (o.LastModified.getTime() >= now - 86400_000) count24h += 1;
      }
    }
    return { ...base, newestLogAt: newest?.toISOString() ?? null, logObjects24h: count24h };
  } catch (err) {
    apiLogger.warn({ err, bucket: logging.targetBucket }, "infra:uploads-access-logs-unreadable");
    return { ...base, newestLogAt: null, logObjects24h: null, error: unreadable(err) };
  }
}

export async function fetchUploads(): Promise<InfraSnapshot["uploads"]> {
  const cfg = uploadsConfig();
  if (cfg.provider !== "s3") return { status: "unconfigured", info: null };
  if (!cfg.bucket) {
    apiLogger.warn({ provider: cfg.provider }, "infra:uploads-bucket-unset");
    return { status: "error", error: "STORAGE_PROVIDER is s3 but S3_UPLOADS_BUCKET is not set.", info: null };
  }
  const bucket = cfg.bucket;
  const s3 = getUploadsS3(cfg.region);
  try {
    const logging = readLogging(s3, bucket);
    const [inventory, versions, cw, checks, accessLogs] = await Promise.all([
      fetchUploadsInventory(s3, bucket),
      fetchUploadsVersions(s3, bucket),
      fetchUploadsCloudWatch(bucket, cfg.filterId),
      logging.then((l) => fetchUploadsChecks(s3, bucket, l)),
      logging.then((l) => fetchUploadsAccessLogs(s3, l)),
    ]);
    return {
      status: "ok",
      info: {
        provider: cfg.provider,
        bucket,
        region: cfg.region,
        ...inventory,
        mirrorGraceHours: MIRROR_GRACE_HOURS,
        versions,
        cloudwatch: cw.cloudwatch,
        requests: cw.requests,
        checks,
        accessLogs,
      },
    };
  } catch (err) {
    apiLogger.warn({ err, bucket }, "infra:uploads-failed");
    return { status: "error", error: friendlyAwsError(err), info: null };
  }
}

/**
 * Password resets and account sign-ups in the last 24 hours (Dec 3, 2026): the
 * counts the operator's log summary gives over MCP, on a page. Only ever called
 * for the platform scope (`isOperator` below): the read is deployment-wide.
 */
async function fetchAccountActivity(): Promise<InfraSnapshot["accounts"]> {
  const windowEnd = new Date();
  const activity = await readAccountActivityAsOperator({ windowStart: new Date(windowEnd.getTime() - 24 * 3600_000), windowEnd });
  if ("unavailable" in activity) {
    const why = activity.reason === "lane-bound" ? "this database hides other organisations' rows from the read" : "a count failed; see the error log";
    return { status: "error", error: `The counts could not be read: ${why}.`, info: null };
  }
  return { status: "ok", info: activity };
}

// ── Public ─────────────────────────────────────────────────────────

/**
 * `scope` has no default (review of 15c7dacb3): a caller that left it out used
 * to get the platform view, which now includes deployment-wide account counts.
 * Whose numbers these are is said out loud at every call.
 */
export async function getInfraSnapshot(force: boolean, scope: InfraScope): Promise<InfraSnapshot> {
  const key = cacheKey(scope);
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.snap;

  // Which panels this audience gets, decided BEFORE anything is fetched.
  //
  // Three of these sections carry an org filter and describe the tenant's own
  // work — their queued sends, their failed emails, whether one of their events
  // is running right now. Everything else reads the HOST or our AWS account:
  // CPU and disk of a shared box, CloudWatch alarms, SES reputation, backup and
  // DR posture, and the last CI deploys, whose commit messages are a running
  // commentary on our engineering. None of that is a tenant's to see.
  //
  // Skipping the calls rather than fetching-then-hiding is the point. A tenant
  // opening this page must not cause CloudWatch, SES and S3 requests against
  // our account, both because they are billed and rate-limited, and because a
  // panel that is only hidden in the UI is one refactor away from not being.
  const isOperator = scope.kind === "platform";
  const notForTenants = <T,>(empty: T) =>
    Promise.resolve({ status: "operator-only" as const, ...empty });

  const instanceId = isOperator ? await getInstanceId() : null;
  const [deploys, alarms, ses, metrics, jobs, recentErrors, emailFailures, database, worker, queues, backup, alerts, heartbeat, errorTrend, abuse, dr, uploads, agent, accounts] =
    await Promise.all([
      isOperator ? fetchDeploys() : notForTenants({ runs: [] }),
      isOperator ? fetchAlarms() : notForTenants({ inAlarm: [] }),
      isOperator ? fetchSes() : notForTenants({ info: null }),
      isOperator ? fetchMetrics(instanceId) : notForTenants({ instanceId: null, values: [] }),
      isOperator ? fetchJobs() : notForTenants({ workerLastSeen: null, rows: [] }),
      fetchRecentErrors(scope),
      fetchEmailFailures(scope),
      isOperator ? fetchDatabase() : notForTenants({ info: null }),
      isOperator ? fetchWorker() : notForTenants({ info: null }),
      fetchQueues(scope),
      isOperator ? fetchBackup() : notForTenants({ info: null }),
      isOperator ? fetchAlerts() : notForTenants({ info: null }),
      fetchHeartbeat(scope),
      fetchErrorTrend(scope),
      fetchAbuse(scope),
      isOperator ? fetchDr() : notForTenants({ rows: [] }),
      isOperator ? fetchUploads() : notForTenants({ info: null }),
      fetchAgentUsage(scope),
      isOperator ? fetchAccountActivity() : notForTenants({ info: null }),
    ]);
  const snap: InfraSnapshot = {
    scope: scope.kind,
    generatedAt: new Date().toISOString(),
    region: REGION,
    build: getBuildInfo(),
    database,
    worker,
    queues,
    heartbeat,
    errorTrend,
    abuse,
    dr,
    uploads,
    backup,
    alerts,
    deploys,
    alarms,
    ses,
    metrics,
    jobs,
    recentErrors,
    emailFailures,
    agent,
    accounts,
  };
  cache.set(key, { at: Date.now(), snap });
  return snap;
}
