# EA-SYS MCP Server Reference

EA-SYS exposes event management capabilities via the [Model Context Protocol (MCP)](https://modelcontextprotocol.io). Any MCP-compatible client (Claude Desktop, Cursor, Claude.ai web, n8n, custom agents) can connect and drive an end-to-end event lifecycle.

**Last updated:** November 19, 2026. **126 tools** across 18 sections, and that number is now pinned by [`__tests__/lib/mcp-tool-inventory.test.ts`](../__tests__/lib/mcp-tool-inventory.test.ts), which registers the real server against a stub and fails CI when this file disagrees with it. It said 71 in this line and 70 in the section title below while the server registered 113, because nothing checked. The same file also pins **What MCP cannot do** below, so a domain listed there as having no tools fails CI the day it gets one.

### July 29, 2026 — Optional registration type + Faculty guard (`0.4.27`)

- **`create_registration`** — `ticketTypeId` is now **optional**. Omit it to register the person *without* a registration type (uncategorised: `ticketTypeId` null, `paymentStatus` defaults to `COMPLIMENTARY`, no seat claim; assign a type later via `update_registration` or the dashboard's bulk Change Type). The hidden **Faculty** type is now refused server-side (`TICKET_TYPE_IS_FACULTY`) on both `create_registration` and per-row in `create_registrations_bulk` — it backs speaker companion registrations and a delegate placed on it disappears from every delegate-facing count. Bulk rows still require a `ticketTypeId`.
- **Reconnect required** — the input schema changed (`required` no longer lists `ticketTypeId`); connected clients (claude.ai web, Claude Desktop, n8n) must disconnect + reconnect to pick it up (`serverInfo.version` 0.4.27).

### July 21, 2026 — Incremental-sync date filters on the two people lists

**Additive, backward-compatible; reconnect your MCP client to see the new params** (pkg 0.4.24 is the cache-invalidation hint — claude.ai web: remove + re-add the connector; Claude Desktop: full quit/relaunch; n8n re-reads on its next connection).

- **`list_speakers` + `list_registrations` gained four optional params:** `createdAfter`, `createdBefore`, `updatedAfter`, `updatedBefore` — ISO 8601 datetimes, bounds **inclusive** (`>=` / `<=`). `updatedAfter` is the incremental-sync checkpoint: store your last run's timestamp and pull only what changed since, instead of full-pulling the roster every run. Both tools already return `createdAt` + `updatedAt` per row to checkpoint against.
- **An unparsable value is an error, not a dropped filter** — the tool returns `{ error, code: "INVALID_DATE_FILTER" }` and runs no query (a typo'd checkpoint can never silently widen to "everything"). The same params exist on the REST `GET /api/events/{eventId}/speakers` + `/registrations` endpoints (documented at `/api-docs`), which 400 with the same code.
- No behavior change when the params are omitted — existing calls are byte-identical.

### June 25, 2026 — Speaker companion registrations, faculty-aware counts, multi-role certs

**November 19, 2026: `import_speakers_from_contacts` takes at most 100 contacts a call** (it was 200), the one limit the dashboard's Import from Contacts now has too (`CONTACT_IMPORT_MAX`); more is refused with `TOO_MANY_CONTACTS`, so import in batches. Package 0.4.66 → 0.4.67: connected clients reconnect to see the new limit.

**November 18, 2026: contacts become speakers with all their details.** An organiser asked the in-app agent to add three faculty "from the master contact"; it made three speakers with a name and an address, then said the contacts held no job title or country, which they did. Three gaps, all closed: `list_contacts` matched the whole search against each field, so a full name found no one (each word must now match a first name, last name, email or organisation, honorifics such as Dr and Prof and stray commas dropped, through the one builder `search_event` also uses); it returned a name, an address and the organisation only, with no id (it now returns the id and every person field, bios cut to a preview above 10 results, and `more: true` when more match than were returned); and `create_speaker` published six of the fields its executor takes (it now takes role, phone, photo, city, state, zipCode, country, specialty and customSpecialty too). New: **`import_speakers_from_contacts`** (`speakers.import`), the Speakers page's Import from Contacts through the same service (`importSpeakersFromContacts` in `speaker-service.ts`): every detail copied, a Faculty registration for each new speaker, an existing speaker skipped and left unchanged. `update_speaker` takes `role` (a stored answer is kept even once retired), `state`, `zipCode` and `customSpecialty`. A Role refusal from `create_speaker`, `update_speaker` and `create_registration` now carries `code: "ROLE_NOT_OFFERED"`, the services' code, or `ROLES_UNREADABLE` when the list could not be read. Package 0.4.65 → 0.4.66: connected clients reconnect.

**November 12, 2026: the CRM product catalogue and the report are admins only.** `create_crm_product` and `update_crm_product` now ask `crm.products.manage`, and `get_crm_report` asks `crm.reports.view`. Admins and a full organisation API key hold both, so their tool lists do not change. A CRM User (and any custom role without the key) no longer has these three tools; `list_crm_products`, `add_deal_product` and `update_deal_product` are unchanged. Package 0.4.59 → 0.4.60: connected clients reconnect to see the change.

**November 11, 2026: certificates go to the people ASSIGNED them, not to a tag.** `autoIssueTag` is gone from `create_certificate_template` / `update_certificate_template` (a client still sending it has it ignored). Three tools were added: `assign_certificate`, `unassign_certificate` and `list_certificate_recipients`; `list_certificate_templates` now returns `_count.assignments` per template. Assigning people who have already answered the certificate survey to an auto-issuing template, or turning `autoIssueOnSurvey` on for a template whose people have already answered, would email certificates at once, so both are refused with `CONFIRM_SEND_NOW` and a `sendNow` count until repeated with `confirmSendNow` set to that number (a number, not `true`: if more people have answered since, the call is refused again with the new count; `sendNow` counts every certificate those people are then sent, other auto-issue templates they were already owed included, listed in `sendNowByTemplate`). **Sending needs `certificates.issue`**: a caller without it (an organisation API key, for one) is refused with `SEND_NOW_NOT_PERMITTED` and nothing changes; it can still assign people who have not answered yet. All three new tools ask a key the API key already holds (`certificates.read` / `certificates.templates.manage`). Package 0.4.54 → 0.4.55 → 0.4.56 (the `confirmSendNow` type): connected clients reconnect to see the tools.

**September 21, 2026: `delete_review_criterion` and `delete_certificate_template` were removed from the server** (owner decision with the Event Agent architecture review: deletes happen in the dashboard, where the record and its dependants are in view; the in-app agent lost the same two tools). Connected clients reconnect to drop them from their lists.

**September 21, 2026, later the same day: seven tools pause for the person's approval.** `send_bulk_email`, `create_zoom_meeting`, `upsert_sponsors`, `replace_session_speakers`, `update_cme_settings`, `delete_promo_code` and `delete_room_type` (and any delete tool added later) gained an optional `confirm` boolean. Called without `confirm: true` they change nothing and answer `{ error, code: "APPROVAL_REQUIRED" }`; the client is expected to tell the person exactly what will happen (who is affected, how many), wait for their yes, and call again with `confirm: true`. claude.ai does this as a question in the chat. n8n workflows that call these tools must send `confirm: true` deliberately. Package 0.4.39; connected clients reconnect to see the parameter.

**September 22, 2026, later still: every successful core-tool result carries `dashboardUrl`.** The link to what the call touched (the row's own page when the result names it, else the surface: `/events/{id}/communications/templates/{templateId}` for a template, `/events/{id}/speakers/{speakerId}` for a speaker, `/events/{eventId}` for a created event), an absolute URL when `NEXT_PUBLIC_APP_URL` is set. Output only, no schema change, no version bump; a client that ignores unknown result fields is unaffected. The CRM and Budget tools run through their own registrars and carry no link yet.

**September 22, 2026, the red-team round: `search_event` finds a full name, and `send_bulk_email` says who it reaches.** The search matched the whole query against each field separately, so "Ahmed Mansour" matched neither the first-name column nor the surname column and a full name found nobody (the agent then told the person the speaker did not exist). Every word must now match one of the name, email or organisation fields, honorifics such as Dr ignored; a one-word query behaves as before. The bulk-email description now states that it reaches only the event's registrations or speakers and cannot email one person or an outside address, after the agent raised a card for every registrant when asked to email one external address. Package 0.4.42 → 0.4.43: connected clients reconnect to see the wording. Graded by golden tasks T2 and X1 (docs/AGENT_GOLDEN_TASKS.md).

**September 25, 2026: `duplicate_email_template`.** Copies an email template on the event, built-in or custom, by slug. The copy is a new custom template with the same subject and bodies, named `<name> (copy)` with slug `<slug>-copy` (numbered when taken) unless a `name` is passed, and it starts DISABLED (not offered for sending until someone switches it on). Its tokens carry over and are reported, never refused, since they were copied rather than invented. Same function as the dashboard's new Duplicate button (`duplicateEmailTemplate` in `src/lib/email-template-create.ts`). `list_email_templates`' description now points at it: on September 24 a "duplicate the speaker invitation" request dead-ended because no tool returned a template's body. Also: `{{honorarium}}`, `{{honorariumAmount}}` and `{{honorariumCurrency}}` are now accepted in a custom template (filled on a send to speakers since September 3; the token check did not know). Package 0.4.43 → 0.4.44: connected clients reconnect to see the tool.

**September 22, 2026, later: `create_email_template`.** A new custom email template on an event (its own name and slug, typically written from a draft the person gives the agent); the built-in templates stay edits through `update_email_template`, whose description now names the tokens a replaced body must keep and which refuses to rewrite a built-in template into token-free text (`TEMPLATE_TOKENS_DROPPED`). Same create function as the dashboard's New template (`src/lib/email-template-create.ts`), so the slug rule and the taken-slug answer cannot drift. Both tools refuse a token no sender fills (`UNKNOWN_TOKENS`): the agent uses existing tokens and never invents one. Package 0.4.41 → 0.4.42: connected clients reconnect to see it. Graded by golden task W8.

**September 22, 2026: the `upsert_sponsors` description says what the executor does.** Its text still named `replace` as the default while the executor has defaulted to `merge` since September 2, 2026 (a sponsor list is appended to, never wiped, unless `mode: "replace"` is passed on purpose). The description now says so; behaviour is unchanged. Package 0.4.40 → 0.4.41: connected clients reconnect to see the new wording. Found by the agent golden task set (docs/AGENT_GOLDEN_TASKS.md).


**No tools were removed and no signatures broke — every MCP tool still does what it did before.** These are behavioral shifts callers should be aware of:

- **`create_speaker` / `create_speakers_bulk` now also create a companion "Faculty" registration** for the speaker (the "attendee facet"), so the speaker is attend-ready — gets a badge, entry barcode, DTCM barcode, check-in, and survey through the normal registration machinery. The tool **inputs + outputs are unchanged**; this is an added side effect. Consequence: after creating a speaker via MCP, a registration also exists, and **`list_registrations` now includes these faculty companions**. They are identifiable two ways: `ticketType.name === "Faculty"` and the new **`ticketType.isFaculty: true`** field now returned by `list_registrations`. Faculty companions are **comp** (`paymentStatus` COMPLIMENTARY) and **uncapped** (don't consume `soldCount`).
- **`get_event_dashboard` / `get_event_stats` (and the `event-registrations-summary` resource) counts are now delegate-focused** — faculty companion registrations are **excluded** from registration counts/status/payment breakdowns/check-in. The response **shape is unchanged**; the numbers are simply more accurate (faculty no longer inflate "Registrations"). A speaker who is *also* a real delegate (their own paid/real registration) still counts as a delegate. Revenue was already faculty-safe.
- **Certificate dedup is now per-template (was per-category).** A person can hold **multiple role-specific certificates** (e.g. Speaker + Moderator + Organizing Committee), each from its own template. The cert MCP tool **signatures are unchanged**; `create_certificate_template` / issuance now allow several templates of the same category to be issued to one recipient. Eligibility excludes recipients who already hold a cert **from that template** (not that category).
- **CME hours take two decimals (Nov 12, 2026, package 0.4.57)**: `cmeHours` on `update_cme_settings`, `create_certificate_template` and `update_certificate_template`, and `hours` on an accreditation, accept 0 to 999.99 with at most two decimal places (3.75). A third decimal is refused. Reconnect to pick up the schema.
- **`create_certificate_template` / `update_certificate_template` gained optional `role` + `cmeHours`** (shipped Phase 1b, additive + backward-compatible). **`role`** is the designation label (drives a `{{role}}` token — e.g. "Speaker", "Moderator"); **`cmeHours`** is static per-template CME hours (drives `{{cmeHours}}`, overriding the event-level value when set; 0 to 999.99 with at most two decimals, pass `null` to clear). CME hours are entered manually per template; issuance stays tag-driven. With per-template uniqueness, this is how you give one person several role certs: make a template per role (each with its own role + cmeHours), tag the person for each, issue each.
- **`create_certificate_template` / `update_certificate_template` gained optional `autoIssueOnSurvey` + `autoIssueTag`** (Phase 2, additive + backward-compatible). When `autoIssueOnSurvey: true` **and** the person holds `autoIssueTag`, the cert is **issued automatically** (rendered + emailed, no operator click) when they complete the event survey — ATTENDANCE templates match the attendee's tags (cert on the registration), APPRECIATION templates match the linked speaker's tags (cert on the speaker). **A tag is required** to match anyone. Idempotent (per-template uniqueness); retry-with-backoff on transient failures; manual Issue stays the backstop for people who surveyed before the template was flagged. `list_certificate_templates` now also returns `role`, `cmeHours`, `autoIssueOnSurvey`, `autoIssueTag`.

### April 22, 2026 — Semantic parity update

An audit of MCP write tools against their REST admin-create counterparts found silent drift where MCP skipped side effects that REST fires. The Phase 0 fix patched these in place (Phase 1 extracted accommodation into a proper service — see `src/services/README.md`). Impact for callers:

- **`create_registration`** now sends the confirmation email + quote PDF for paid tickets with outstanding payment (`paymentStatus ∈ {UNASSIGNED, UNPAID, PENDING}`). Before the fix, paying registrants created via MCP silently received no email. Defaults now match the dashboard: `UNASSIGNED` for paid tickets, `COMPLIMENTARY` for free. The atomic `soldCount` increment guard now runs inside the transaction — MCP-created registrations properly count against ticket sell-through and sold-out is enforced. `qrCode` is now generated, so MCP-created registrations are visible to the on-site check-in scanner. New optional inputs: `phone`, `city`, `country`, `paymentStatus` (backward compatible; existing required fields unchanged).
- **`create_speaker`** now syncs to the org-wide Contact store with the full payload (phone/city/country/photo/bio/registrationType) and fires the admin notification. Before the fix, MCP-created speakers didn't appear in the Contact store. New optional inputs: `phone`, `city`, `country`, `photo`, `registrationType`.
- **`create_registrations_bulk` / `create_speakers_bulk`** send one batched admin notification per bulk call (not per row). Bulk registrations now generate `qrCode` per row and atomically increment `soldCount`.
- **`create_accommodation`** is now service-backed — REST route and MCP tool both call `src/services/accommodation-service.ts`. Response shape unchanged for MCP callers; error codes now use a typed union (`MISSING_ASSIGNEE`, `INVALID_DATES`, `EVENT_NOT_FOUND`, `REGISTRATION_NOT_FOUND`, `SPEAKER_NOT_FOUND`, `REGISTRATION_HAS_ACCOMMODATION`, `SPEAKER_HAS_ACCOMMODATION`, `ROOM_NOT_FOUND`, `GUEST_COUNT_EXCEEDS_CAPACITY`, `NO_ROOMS_AVAILABLE`, `UNKNOWN`).

If your n8n flows / Claude prompts were working around the missing email send by firing a separate `send_bulk_email` after `create_registration`, you can now drop that step for paid registrations — the quote PDF arrives automatically.

---

## Connection Options

There are three ways to connect, matching the three MCP transports:

### 1. Claude.ai web — OAuth 2.1 (Custom Connector)

The browser-based client. Uses the MCP spec's OAuth flow — no manual API keys.

1. Open claude.ai → **Settings → Integrations → Add Custom Connector**
2. URL: `https://events.meetingmindsgroup.com/api/mcp`
3. Sign in to EA-SYS when the consent popup appears
4. Approve the requested access (requires ADMIN / SUPER_ADMIN / ORGANIZER role)

Claude.ai handles Dynamic Client Registration, PKCE S256, and token refresh automatically. See `docs/MCP_OAUTH.html` for architectural detail.

### 2. Claude Desktop — via `mcp-remote` + API key

Claude Desktop can't speak Streamable HTTP directly, so use the `mcp-remote` bridge package. Add to your Claude Desktop config:

```json
{
  "mcpServers": {
    "ea-sys": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote@latest",
        "https://events.meetingmindsgroup.com/api/mcp",
        "--header",
        "x-api-key:mmg_your_api_key_here"
      ]
    }
  }
}
```

Config file location:
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

After editing, fully quit and relaunch Claude Desktop (Cmd+Q / Alt+F4 — reloading the window isn't enough).

**Note**: the correct npm package is `mcp-remote` (unscoped). `@anthropic-ai/mcp-remote` does not exist.

### 3. Direct HTTP — for n8n, Python SDK, Cursor, custom clients

Any MCP client that speaks Streamable HTTP directly:

```
POST https://events.meetingmindsgroup.com/api/mcp
Headers:
  Content-Type: application/json
  Accept: application/json, text/event-stream
  x-api-key: mmg_your_api_key_here
Body:
  {"jsonrpc":"2.0","method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"my-client","version":"1.0.0"}},"id":1}
```

Response includes `Mcp-Session-Id` header — echo it back on subsequent requests for stateful sessions (30-min TTL).

## Authentication

Two authentication methods are supported on `/api/mcp`, checked in order:

1. **API key** (`x-api-key: mmg_...` or `Authorization: Bearer mmg_...`) — for Claude Desktop, n8n, scripts. Managed in EA-SYS at **Settings → API Keys**. Format `mmg_` + 64 hex. Optional expiry. Scoped to one organization.
2. **OAuth Bearer token** (`Authorization: Bearer mcp_at_...`) — minted by the OAuth flow for claude.ai web. 30-day TTL, refreshable.

Both return the same `{ organizationId }` context, so downstream tools don't care which method authenticated the request. Tools are automatically scoped to the authenticated org.

## The operator's tool (1, not counted below)

`get_system_log_summary` is not part of the shared tool set and is not in the
125 below. It is listed only for the **platform operator** (SUPER_ADMIN)
connected through OAuth as themselves, the same people who can open the
`/logs` page. It is never listed for an API key, an admin or an organiser.

| Tool | What it returns |
|------|-----------------|
| `get_system_log_summary` | For the last 1 to 72 hours (default 4): each warning and error message name with its count and its first and last time, plus true totals per level. Read-only |

Inputs: `hours`, `level` (`warn_and_error`, `error`, `all`), `examples`
(0 to 3, default 0), `contains` (part of a message name), `accounts`
(default false).

**`accounts: true` adds counts of password resets and account sign-ups**
(Dec 3, 2026) for the same window: resets asked for, completed, and how many
of those confirmed the address; accounts made at `/signup`; addresses
confirmed; accounts created; and asked for against completed over the seven
days to the window's end. The log holds only what went wrong; these say how
much happened. They are numbers from the database (`AuditLog`, `User`,
`AccountProfile`), for the whole deployment, read on the privileged lane by
`src/lib/agent/operator-account-activity.ts`. When they cannot be read the
block says `unavailable` with a short reason and the log summary still stands.
"Addresses confirmed" counts the date an account carries now, so a later
confirmation of the same account moves it.

**It returns no text from a log line.** Anyone on the internet can make the
application log text of their choosing (a slug, a user agent), and an
assistant reading that text could take it for an instruction. Names are the
developers' own message names; an example is the line's identifiers, numbers
and short codes, with every other value replaced by a note such as
`[text, 38 chars]`. To read a line in full, open `/logs`. The log it reads is
the database log table only (warnings and errors, 30 days), not CloudWatch.

The grant that reaches it lasts 30 days and renews, longer than the 48 hour
browser session the `/logs` page needs. Revoke the connector's grant to end it.

## Tools (126 total)

### Organization-level (6)

| Tool | Description |
|---|---|
| `list_events` | All events with status, dates, registration/speaker/session counts |
| `create_event` | Create a new event — slug auto-generated, WEBINAR type auto-provisions Zoom |
| `update_event` | Safe-to-change fields only: name, description, venue, address, city, country, tag, specialty, `code` (invoice prefix), `taxRate` (0-100), `taxLabel`. Slug, dates, eventType and org are refused by design. |
| `list_contacts` | Search org-wide contact store by name (each word), email, organisation or tag; returns each contact's id and every person field |
| `create_contact` | Add a contact to the org store |
| `update_contact` | Any subset of title, names, organization, jobTitle, bio, specialty, phone, photo, city, state, zipCode, country, notes, tags. Email is **immutable** here. |

### Event info + dashboards (6)

| Tool | Description |
|---|---|
| `get_event_info` | Event details: name, dates, venue, status, counts |
| `get_event_stats` | Basic dashboard: registration/payment/speaker/abstract status counts |
| `get_event_dashboard` | Rich aggregate: counts + upcoming sessions + live now + recent registrations + agreement signed/unsigned. **Replaces 5-call sequences.** |
| `get_event_analytics` | Reporting aggregate: registration funnel by status/type/tier/day, check-in metrics (rate, no-shows, hourly rush curve, peak hour, by-staff) and the per-attendee check-in log. |
| `list_rsvps` | The event's RSVPs (a gala dinner, parallel workshops, a site visit — an event can run several, each with its own guest list). Each carries its options, per-item headcounts (attendees + guests + total seats), an invited/responded/pending summary, and per-invitee responses. **Grouped by RSVP** so a dinner headcount and a workshop headcount are never summed. Optional `campaignId` (narrow to one), `status` (PENDING/RESPONDED) + `limit`. Read-only. |
| `search_event` | Cross-domain substring search across registrations, speakers, abstracts, contacts |

### Registrations & tickets (9)

| Tool | Description |
|---|---|
| `list_registrations` | Filter by status, paymentStatus, ticketTypeId, and created/updated date ranges (`createdAfter`/`createdBefore`/`updatedAfter`/`updatedBefore`, ISO 8601, inclusive) |
| `create_registration` | Register an attendee; `ticketTypeId` optional (omit ⇒ uncategorised, COMPLIMENTARY; Faculty type refused); returns `existingRegistrationId` on duplicate |
| `create_registrations_bulk` | Up to 100 in one call, per-row `{ created, errors }`. Pre-dedups by email; a CANCELLED row does not block a re-registration. |
| `update_registration` | Status, paymentStatus, ticketTypeId, attendee details (auto-adjusts `soldCount`) |
| `bulk_update_registration_status` | Update status + paymentStatus on up to 200 registrations in one transaction |
| `check_in_registration` | Mark registration as CHECKED_IN |
| `list_unpaid_registrations` | `paymentStatus IN (UNPAID, PENDING, FAILED)`, optional `daysPending` cutoff |
| `list_ticket_types` | Registration types with pricing |
| `create_ticket_type` | Auto-generates Early Bird / Standard / Onsite tiers |

### Speakers (7)

| Tool | Description |
|---|---|
| `list_speakers` | Filter by status (INVITED/CONFIRMED/DECLINED/CANCELLED) and created/updated date ranges (`createdAfter`/`createdBefore`/`updatedAfter`/`updatedBefore`, ISO 8601, inclusive) |
| `create_speaker` | Add speaker; returns `existingId` on duplicate email |
| `create_speakers_bulk` | Up to 100 in one call, per-row `{ created, errors }` so one bad row cannot kill the batch. Pre-dedups by email within the payload. |
| `import_speakers_from_contacts` | `contactIds` (up to 100 a call, from `list_contacts`): makes them speakers with every detail the contact holds, each with a Faculty registration; one already a speaker is skipped and left unchanged. Same service as the Speakers page's Import from Contacts |
| `update_speaker` | Status + title/role/bio/org/jobTitle/phone/city/state/zipCode/country/specialty/customSpecialty/tags; post-update `syncToContact` |
| `list_speaker_agreements` | `filter: signed / unsigned / all`. Reads `Speaker.agreementAcceptedAt` |
| `upload_speaker_agreement_template` | Upload the per-event .docx mail-merge template used to generate personalized speaker agreements. 10/hr per user. |

### Schedule (8)

| Tool | Description |
|---|---|
| `list_sessions` | Filter by track. Each row carries `type` (`SESSION` or a break item) |
| `create_session` | Includes topics (with optional per-topic `abstractId`) + per-session roles + `capacity`; validates times fall within event dates in the event's timezone. `type: WORKSHOP/SYMPOSIUM` are program types (speakers/topics/track allowed, like SESSION); `type: REGISTRATION/BREAK/LUNCH/NETWORKING` creates a **break item** — a plain agenda time block that cannot carry speakers/topics (rejected with `BREAK_ITEM_HAS_PROGRAM`) |
| `update_session` | Name/description/times/location/capacity/trackId/status/`type` with same tz-aware date validation. Converting to a break item is rejected with `BREAK_ITEM_HAS_PROGRAM` while the session still has speakers/topics or an attached Zoom meeting, and with `WEBINAR_ANCHOR_SESSION` for a webinar's anchor session |
| `add_topic_to_session` | Append a topic with speaker assignments. Refuses break items (`BREAK_ITEM_HAS_PROGRAM`) — as do `add_speaker_to_session` / `replace_session_speakers` |
| `add_speaker_to_session` | Assign with a role (SPEAKER/MODERATOR/CHAIRPERSON/PANELIST). Idempotent: the same role again is a no-op, a different one updates. |
| `remove_speaker_from_session` | Remove a speaker from a session. |
| `replace_session_speakers` | Replace ALL speakers on a session in a single atomic operation. |
| `list_live_sessions_now` | Currently running sessions + optional lookahead window. Break items are excluded (as they are from `get_event_dashboard` / `get_event_stats` session counts) |

### Tracks (2)

| Tool | Description |
|---|---|
| `list_tracks` | All tracks with session counts |
| `create_track` | Name + color + description |

### Abstracts & reviews (13)

| Tool | Description |
|---|---|
| `list_abstracts` | Filter by status, themeId |
| `update_abstract_status` | ACCEPT/REJECT/REVISE with notes. Fires speaker email + audit log. Structured errors for WITHDRAWN / notification-failed cases |
| `list_abstract_themes` | Categories |
| `create_abstract_theme` | Create a category |
| `list_review_criteria` | Scoring criteria with weights |
| `create_review_criterion` | Create a criterion (integer weight 1-100; weights are meant to sum to 100 across criteria) |
| `update_review_criterion` | Update a criterion's name/weight/sortOrder |
| `list_reviewers` | Users assigned via `event.settings.reviewerUserIds` |
| `assign_reviewer_to_abstract` | Assign a reviewer to a specific abstract; **upserts** the role on re-call (PRIMARY/SECONDARY/CONSULTING) |
| `unassign_reviewer_from_abstract` | Remove a per-abstract reviewer assignment (preserves any submission) |
| `submit_abstract_review` | Create or update the current reviewer's submission (upserts on abstractId+reviewerUserId). |
| `admin_submit_review_on_behalf` | Org-admin: record a review on behalf of a specific human reviewer. |
| `get_abstract_scores` | Return all reviewer submissions on an abstract plus per-criterion + overall aggregates (mean/min/max, count). |

### Accommodation (9)

| Tool | Description |
|---|---|
| `list_hotels` | All event hotels |
| `create_hotel` | Name, address, stars, contact email/phone |
| `list_room_types` | Rooms with capacity, price, availability (totalRooms - bookedRooms) |
| `create_room_type` | Add a room type to a hotel. |
| `update_room_type` | Update a room type's price, capacity, totalRooms, name, description, currency, or isActive. |
| `delete_room_type` | Delete a room type. |
| `list_accommodations` | Room bookings (filter by status) |
| `create_accommodation` | Book a room for a registrant or speaker — atomic overbooking guard |
| `update_accommodation_status` | PENDING/CONFIRMED/CHECKED_IN/CHECKED_OUT/CANCELLED (releases room on cancel) |

### Webinar (7)

| Tool | Description |
|---|---|
| `get_webinar_info` | `settings.webinar` + anchor session + linked ZoomMeeting (join URL, passcode, recording status) |
| `list_webinar_attendance` | KPIs (registered/attended/rate/avg watch time) + top-N attendee rows |
| `list_webinar_engagement` | Polls with per-question data + Q&A list |
| `list_zoom_meetings` | Sessions with a linked Zoom meeting or webinar: type, status, join URL (was in-app only until Sep 21, 2026) |
| `create_zoom_meeting` | Create a Zoom meeting or webinar linked to a session (`sessionId`, optional `meetingType`, `passcode`, `waitingRoom`). Needs Zoom configured for the org and enabled for the event |
| `list_live_polls` | The live polls on our own webinar page (not Zoom's), newest first, up to 100: status DRAFT/OPEN/CLOSED, votes and percent per option, voters, and whether live polls are switched on. `webinar.analytics.read` |
| `create_live_poll` | Draft a poll: `question` (3 to 300 chars), `options` (2 to 6, no two the same), optional `allowMultiple`. **Saved as a DRAFT only**; a person launches it from the Webinar Console, and no tool launches, closes or edits a poll. Refused: 30 an hour per person per event (`RATE_LIMITED` with `retryAfterSeconds`), 20 drafts already waiting (`TOO_MANY_DRAFTS`), a question matching a waiting draft (`DUPLICATE_POLL`). `webinar.manage` |

WEBINAR-type events only.

### Surveys (3)

| Tool | Description |
|---|---|
| `list_surveys` | The event's surveys: id, name, open or closed, whether it is the certificate (CME) survey, response mode, question and response counts. `surveys.read` |
| `get_survey_results` | Optional `surveyId` (omit for the certificate survey): total responses, then per question the rating average and distribution, option counts, or the newest 100 free-text answers. **No respondent names or emails.** `surveys.read` |
| `create_survey` | An extra survey: `name`, `questions[]` (`rating_1_to_5`, `single_select` with 2 to 20 `options`, `text` with optional `maxLength`; 1 to 50), optional `responseMode` (ONCE / ONCE_PER_DAY). **Created closed** and never the certificate survey; no intro or thank-you HTML. Refused: 5 an hour per person per event, 10 surveys on the event (`TOO_MANY_SURVEYS`), a name already used (`DUPLICATE_SURVEY`). `surveys.manage` |

No tool opens, edits or deletes a survey, or submits an answer.

### Sponsors (3)

| Tool | Description |
|---|---|
| `list_sponsors` | `Event.settings.sponsors` grouped by tier |
| `upsert_sponsors` | Replace-all semantics; URL scheme whitelist rejects `javascript:`/`data:` |
| `research_sponsor` | Web-scrape a prospective sponsor for a profile to brief an approach. 30/hr per user+event. |

### Promo codes (4)

| Tool | Description |
|---|---|
| `list_promo_codes` | Code, discountType/Value, usage counts, validity window |
| `create_promo_code` | PERCENTAGE (1-100) or FIXED_AMOUNT, optional ticketTypeIds restriction |
| `update_promo_code` | Edit description/discount/validity/isActive |
| `delete_promo_code` | **Soft delete** via `isActive: false` — usage history preserved |

### Invoices (4)

| Tool | Description |
|---|---|
| `list_invoices` | Filter by type (INVOICE/RECEIPT/CREDIT_NOTE) and status |
| `create_invoice` | Generate invoice PDF for a registration; uses event's invoice counter |
| `send_invoice` | Email the PDF to the attendee; flips DRAFT → SENT |
| `update_invoice_status` | DRAFT/SENT/PAID/OVERDUE/CANCELLED/REFUNDED. **REFUNDED is DB-only — does NOT call Stripe** |

### Email templates + communications (7)

| Tool | Description |
|---|---|
| `list_email_templates` | Pre-built + event-level overrides |
| `create_email_template` | A NEW custom template on the event with its own name and slug (a faculty welcome, joining instructions), typically from a draft. Requires `name`, `subject`, `htmlContent`; `slug` derived from the name when omitted; refuses a built-in slug (`SYSTEM_SLUG`, use `update_email_template`) and a taken one (`SLUG_TAKEN`). Refuses a token no sender fills (`UNKNOWN_TOKENS`, with `allowedTokens` to choose from): the agent uses existing tokens and never invents one (owner rule, September 22, 2026). Sent from Communications (bulk, any audience) or a speaker's Send Email menu; `send_bulk_email` does not take a saved template. |
| `duplicate_email_template` | Copy a template (built-in or custom) by `slug` into a new custom template: same subject and bodies, `<name> (copy)` / `<slug>-copy` (numbered when taken) unless `name` is given. Starts DISABLED; switch it on in its editor. Tokens carry over and are reported, not refused. Codes `SOURCE_NOT_FOUND`, `NO_FREE_SLUG`, `INVALID_NAME`. Write tool, no approval card. |
| `update_email_template` | Edit subject/htmlContent/textContent per event, by slug: a built-in one (creates the event's own copy from the default if missing) or a custom one. The description now names the tokens a replaced body must keep (`{{speakerName}}`, `{{presentationDetails}}`, `{{agreementBlock}}` on the speaker invitation; `{{paymentBlock}}` on the registration confirmation), and since September 22, 2026 an invented token is refused (`UNKNOWN_TOKENS`, with `allowedTokens`) and a built-in template's new body that carries NONE of the tokens its sender fills is refused (`TEMPLATE_TOKENS_DROPPED`): that is a different email, made with `create_email_template`, not an edit of this one. |
| `reset_email_template` | Delete event-level override — system default used on next send |
| `send_bulk_email` | Send to a filtered audience (registrations or speakers). Routes through the same pipeline as the dashboard, so branding, the viability precheck and the invalid-filter guard all apply. 10/hr per event. |
| `get_speaker_agreement_template` | Returns the uploaded `.docx` template pointer (upload stays dashboard-only — file uploads don't fit MCP transport) |

### Scheduled emails (2)

| Tool | Description |
|---|---|
| `list_scheduled_emails` | PENDING/PROCESSING/SENT/FAILED/CANCELLED with send stats |
| `cancel_scheduled_email` | PENDING → CANCELLED |

### Certificates (7)

| Tool | Description |
|---|---|
| `list_certificate_templates` | All templates per category (ATTENDANCE / APPRECIATION) + event-level CME hours + accreditations. Each template carries `backgroundPdfUrl` and `textBoxes[]` (positioned overlays with `{{tokens}}`). The cover email is the event's Certificate Delivery email template (see `update_email_template`), not a field on the certificate template (the per-template cover was removed Sep 18, 2026). |
| `create_certificate_template` | New template: `name`, `category`, optional `backgroundPdfUrl` (upload via POST `/api/upload/pdf` first to get a `/uploads/...` URL), optional `textBoxes[]`, optional `role` + `cmeHours`, optional `autoIssueOnSurvey` (survey-gated auto-issue; a new template has nobody assigned, so nothing is sent until people are). PNG/JPG uploads server-convert to single-page PDFs. |
| `update_certificate_template` | Patch by `templateId`: change name / backgroundPdfUrl / textBoxes / sortOrder / `role` / `cmeHours` / `autoIssueOnSurvey`. Pass `null` on `role`/`cmeHours` to clear. Turning `autoIssueOnSurvey` on is refused with `CONFIRM_SEND_NOW` (and a `sendNow` count) when assigned people have already answered the survey, until the call is repeated with `confirmSendNow` set to that number; refused with `SEND_NOW_NOT_PERMITTED` when the caller lacks `certificates.issue`. The cover email is edited on the event's Certificate Delivery email template (`update_email_template`). Category is immutable post-create. |
| `update_cme_settings` | Event-level CME hours + accrediting bodies. Read by the `{{cmeHours}}` / `{{accreditationBody}}` / `{{accreditationReference}}` tokens on either category. |
| `list_certificate_recipients` | The recipients report: one row per person per certificate with the state (`SENT`, `ISSUED_NOT_SENT`, `SENDING`, `WAITING_FOR_SURVEY`, `READY`, `FAILED`, `REVOKED`, `CANCELLED`), survey date, certificate number and CME hours; per-template totals; and `answeredNotAssigned` (answered the certificate survey, assigned nothing). Optional `templateId`. Rows capped at 500. |
| `assign_certificate` | Put people on a template's list: `templateId` plus exactly one of `registrationIds` (ATTENDANCE), `speakerIds` (APPRECIATION) or `emails` (matched to the event's people; the rest come back in `unmatched`). The assignment decides who receives the certificate on every path. Refused with `CONFIRM_SEND_NOW` and a `sendNow` count (every certificate those people are then sent, `sendNowByTemplate` naming them) when the template auto-issues and some of them have already answered the survey, until repeated with `confirmSendNow` set to that number; refused with `SEND_NOW_NOT_PERMITTED` when the caller lacks `certificates.issue`. |
| `unassign_certificate` | Take people off a template's list (`registrationIds` or `speakerIds`). Someone who holds the certificate stays (`keptIssued`): revoking is done in the dashboard. |

### Media + misc (1)

| Tool | Description |
|---|---|
| `list_media` | Org media library (upload stays dashboard-only) |

### CRM (28)

| Tool | Description |
|---|---|
| `list_crm_deals` | List CRM deals, filterable by the event they count under or by corporate project. A deal on a corporate project names it, with its days, place and the event it counts under when the project is linked to one. |
| `get_crm_deal` | Full detail for ONE deal: fields, the event or corporate project it is for, its line-item products (with a currency-aware products total), the contacts on the deal (with roles), recent notes/activity, and open tasks. |
| `create_crm_deal` | Create a deal for an event (`eventId`) or for a corporate project (`projectId`): exactly one of the two. |
| `update_crm_deal` | Update a deal's fields: name, dealValue, currency, expectedClose (ISO date), eventId or projectId (move the deal to another event or to a corporate project; naming one clears the other, and a deal cannot be left on neither), pipeline (deal CATEGORY CORPORATE |
| `move_crm_deal_stage` | Move a deal to another pipeline stage (by stage name or id). |
| `close_crm_deal` | Close a deal as WON or LOST. |
| `list_crm_pipeline` | List the CRM pipeline stages in board order, with each stage's deal count. |
| `list_crm_deal_types` | List the org's configurable deal TYPES (business lines like 'Sponsorship Inquiry', 'Industry Symposium') — the admin-editable dropdown shown on deals. |
| `list_crm_companies` | List CRM accounts (companies) with per-account deal counts AND per-currency deal value: Open (pipeline) / Won / Lost / Total. |
| `get_crm_company` | Full detail for ONE CRM account: profile, per-currency Open/Won/Lost/Total deal value (LOST separate, never in Total), its deals, and its people. |
| `create_crm_company` | Create a CRM account (company) — or link to the existing one if the name already exists (deduped on the normalized name; a near-duplicate is created but flagged for human review). |
| `update_crm_company` | Update a CRM account's fields: name, industry, website, phone, country, city, notes, tags (REPLACES the whole list), needsReview (set false once you've confirmed a flagged near-duplicate is distinct). |
| `list_crm_projects` | List corporate projects (work that is not an event in the system): client, days, place, owner, deal counts and per-currency value, and the event a project is linked to when it was entered by mistake for one. |
| `create_crm_project` | Create a corporate project, so a deal can be created on it (`create_crm_deal` with `projectId`). One name per organisation. |
| `list_crm_contacts` | List CRM business contacts (the people at accounts). |
| `create_crm_contact` | Create a CRM business contact — or link to the existing one if the email already exists (deduped on the normalized email). |
| `update_crm_contact` | Update a CRM contact's fields: firstName, lastName, email (kept deduped), companyId (re-point to another account; null unlinks), jobTitle, phone, mobile, country, notes, ownerEmail (reassign; null uno |
| `list_crm_products` | List the org's product/service catalog (the sellable items put on deals as line items). |
| `create_crm_product` | Add a product/service to the org catalog. Admins only (`crm.products.manage`). |
| `update_crm_product` | Update a catalog product: name, category, sku, source (IN_HOUSE/OUTSOURCED), price, currency, priceIncludesTax. Admins only (`crm.products.manage`). |
| `list_crm_deal_products` | List the line-item products on ONE deal, with a currency-aware products total. |
| `add_deal_product` | Add a catalog product as a line item on a deal. |
| `update_deal_product` | Update a deal line item's unitPrice and/or quantity. |
| `list_crm_tasks` | List CRM follow-up tasks. |
| `create_crm_task` | Create a CRM follow-up task. |
| `complete_crm_task` | Mark a CRM task done. |
| `add_crm_note` | Log a note / call / meeting on a CRM record. |
| `get_crm_report` | Admins only (`crm.reports.view`). Pipeline report: per-stage deal counts + values, open-pipeline rollup, won/lost totals with win rate, and a per-rep leaderboard. Optional `eventId` or `projectId` filter (the heading says which). Optional `groupBy` (`pipeline`, `owner`, `event`, `project`, `attribution`, `dealType`, `lostReason`, `expectedCloseMonth`, `closedMonth`) adds a breakdown with counts, values and win rate per group. |

Sponsorship pipeline. Registered from inside the CRM module (`src/crm/agent-tools.ts`) rather than the core registrar, which is why an earlier hand-maintained count missed all 26 of them.

### Not on MCP: nothing, since September 21, 2026

`list_zoom_meetings` and `create_zoom_meeting` were the last two tools on one
door only (the in-app AI Agent) until Event Agent Phase 1 registered them here
on September 21, 2026. Phase 4 the same day deleted the in-app door's own
hand-written definition list, so a tool now has ONE registration, in
`src/lib/agent/register-mcp-tools.ts`, and both doors read it. The mirror-image
drift this section used to warn about (in July, five session tools were on
MCP and missing from the agent's list, so n8n could call what the in-app agent
could not discover) can no longer happen: an executor that is not registered is
reachable by neither door, and `__tests__/lib/mcp-tool-inventory.test.ts` pins
this reference against what is registered.

## What MCP cannot do, and why

The list above answers *what MCP can do*. This one answers the question an
integrator actually asks next, and it separates the two things that look
identical from outside: **a decision we took**, and **a thing nobody has built
yet.** Without that split, a caller who hits a wall cannot tell whether to file
a request or stop asking, and neither can the next developer.

| Domain | MCP surface | Which kind, and why |
|---|---|---|
| **HR** (attendance + leave) | **None** | **A decision, and a shipped one.** `canViewHr` refuses API keys outright: an API key is not a person, HR data is about people, and a key leaked into an integration should not be able to read who was off sick. `HR_MODULE_PLAN.md` §12 names six tools and says the admin-equivalence of an org key "has to be re-examined here before these tools ship". It has been, and the answer was no. **Building them needs that decision reversed, not just the code written** — read §12 alone and you would ship six tools that 403 on every call. |
| **Speaker reimbursements** | None | Not built. Also the domain with the most sensitive payload in the system (passport scans, bank details), so an API-key surface here deserves the HR question asked deliberately rather than by default. |
| **Group registration** | None | Not built, and named: `list_groups`, `create_group`, "fast-follow when an integration needs it" (`GROUP_REGISTRATION_PLAN.md` §8). |
| **Session proposals** | None | Not built, and named: `list_session_proposals` plus theme CRUD (`SESSION_PROPOSALS_PLAN.md` §6). |
| **Travel grants** | None | Not built. A read-only `list_travel_grants` is called an obvious fast-follow in `TRAVEL_GRANT_PLAN.md` §7. |
| **DTCM spare-code pool** | None | Not built, never proposed. Note what a tool here would hand out: door credentials in bulk. |
| **The CME survey and survey answers** | Reads, plus closed extra surveys | **A decision** (Oct 30, 2026). `surveyCompletedAt` is a certificate-issuing trigger, so a tool that edits the certificate survey or submits an answer would mint CME certificates as a side effect. `create_survey` can only make an extra survey (the service never sets `gatesCertificates`, and only the certificate survey sets `surveyCompletedAt`), it starts closed, and nothing opens, edits or answers one. |
| **Sign-in activity** | None | **A decision.** `LOGIN_ACTIVITY.md` records that MCP, API-key and OAuth access are deliberately not in scope for that view; it is a web sign-in record, not an access log. |
| **Certificate issuing** | Templates only | **A decision.** Template CRUD and CME settings are exposed; the Issue flow is not, because it carries an interactive review gate before a batch of real serialized certificates goes out. Operator-only by design. |
| **Refunds and credit notes** | None | **A decision.** Money movement stays on the dashboard. `update_invoice_status` was deliberately narrowed to CANCELLED/OVERDUE in June 2026 so a status flip could not stand in for a refund. |
| **Media** | `list_media` only | Not built. Upload has no MCP path; MCP is JSON-RPC and file bodies do not fit it cleanly, which is the same reason `upload_speaker_agreement_template` takes a URL rather than bytes. |
| **Analytics** | `get_event_analytics` only | Partial. Event-scoped reporting is exposed; the visitor-analytics dashboard added Aug 2026 is not. |

### One open question, flagged rather than answered

`list_registrations` returns `qrCode` **and** `dtcmBarcode`. Both are physical
access credentials: the first is the entry barcode scanned at the door, the
second the Dubai DTCM compliance code. The dashboard treats them as a boundary
narrower than finance, `canViewEntryBarcode` deliberately excludes MEMBER while
including ONSITE, and MCP returns them anyway on the recorded ground that an org
API key is admin-equivalent.

That was a defensible call when it was made. Two things have changed since: DTCM
codes may now be **shared between two registrations** (Aug 27), and the check-in
gate tightened around them. So a leaked org key is now a bulk dump of door
credentials for every attendee of every event in the org.

It is written here as a **decision to re-take**, not as a finding. The precedent
worth naming is the survey one: `surveyCompletedAt` was a harmless feedback flag
until certificate auto-issue turned it into a credential trigger, and nobody went
back to re-audit who was allowed to set it. **When a field's blast radius
changes, re-audit every surface that returns it.**

## Resources (6)

Read-only snapshots that MCP clients can discover without tool calls.

| Resource URI | Description |
|---|---|
| `ea-sys://events` | All events in the org |
| `ea-sys://events/{eventId}/info` | Event details + counts |
| `ea-sys://events/{eventId}/registrations/summary` | Registration counts by status and payment |
| `ea-sys://events/{eventId}/speakers` | All speakers with status |
| `ea-sys://events/{eventId}/agenda` | Full session agenda with tracks + speakers |
| `ea-sys://events/{eventId}/abstracts/summary` | Abstract counts by status and theme |

## Prompts (7)

Pre-built workflow templates that guide clients through common tasks.

| Prompt | Arguments | Description |
|---|---|---|
| `setup-event` | eventId | Set up tracks, registration types, and sessions |
| `registration-report` | eventId | Comprehensive registration + payment report |
| `speaker-management` | eventId | List, invite, track speaker confirmations |
| `agenda-builder` | eventId | Build agenda with tracks, sessions, speakers |
| `abstract-review` | eventId | Review workflow: scores + status updates |
| `event-communications` | eventId | Draft and send emails |
| `pre-event-checklist` | eventId | Readiness check across all event areas |

## Rate Limits

EA-SYS applies rate limits at two layers: a **global MCP request quota** (all tool calls share one counter), and **per-tool buckets** for operations that are expensive or abuse-prone (outbound scraping, bulk email, file upload). Wave 2 teams should treat these as hard limits and serialise writes accordingly — concurrent calls that share a bucket are the easiest way to burn through a quota.

### Global

| Scope | Limit | Bucket key |
|---|---|---|
| MCP tool calls per API key / OAuth token | **100 / hour** | `mcp-<keyPrefix>` |

The MCP HTTP endpoint returns a **spec-compliant 429** with:
- `Retry-After: <seconds>` header
- JSON body `{ error, code: "RATE_LIMITED", retryAfterSeconds, limit, windowSeconds }`

Back off for `retryAfterSeconds` before retrying. No jitter needed — the bucket is a sliding window.

### Per-tool buckets

These fire **before** the global bucket counts the call, so a rate-limited tool call does not consume global quota.

| Tool | Limit | Window | Bucket key | Rationale |
|---|---|---|---|---|
| `send_bulk_email` | **10 / hour** | 1 hour | `agent-email-<eventId>` | Per-event so one event's campaign doesn't starve another |
| `research_sponsor` | **30 / hour** | 1 hour | `research-sponsor:<userId>:<eventId>` | Outbound web scrape — separate bucket so abuse can't piggyback on global budget |
| `upload_speaker_agreement_template` | **10 / hour** | 1 hour | `agreement-template-upload:<userId>` | Matches dashboard upload quota — can't be bypassed via MCP |

Every per-tool rejection returns a structured MCP response (not HTTP 429) with the same fields:

```json
{
  "error": "Rate limit exceeded: <n> <operation> per <scope>. Retry after <s>s.",
  "code": "RATE_LIMITED",
  "retryAfterSeconds": 1234,
  "limit": 10,
  "windowSeconds": 3600
}
```

### OAuth flows (separate surface)

| Scope | Limit |
|---|---|
| OAuth client registration (DCR) | 10 / hour / IP |
| OAuth authorize | 30 / hour / IP |
| OAuth token exchange | 60 / hour / client_id |
| OAuth revocation | 30 / hour / IP |

### Recommendations for agent implementations

1. **Serialise writes.** Firing 3–4 concurrent `create_*` / `update_*` calls will trigger the global bucket's write-detection — prefer batch endpoints (`create_registrations_bulk`, `create_speakers_bulk`, `bulk_update_registration_status`) when the dataset allows.
2. **Pre-check with `list_*` tools.** Reads do count against the 100/hr global quota, but `list_ticket_types` + `list_registrations` before a write is still cheaper than a write that races into a 429 mid-batch.
3. **Respect `Retry-After`.** Both the global 429 and per-tool responses include explicit retry windows. Agents that sleep-retry without reading the header will compound the problem.
4. **Observe the split.** If a `send_bulk_email` call gets `RATE_LIMITED` with a per-event window, switching to a different event restores capacity. If the global MCP bucket is hit, all tools are blocked until the window slides.

## Architecture

```
 Browser (claude.ai)        Claude Desktop / n8n         Custom MCP client
         │                           │                           │
    OAuth 2.1                   x-api-key                   x-api-key
         │                           │                           │
         └───────────┬───────────────┴───────────────────────────┘
                     │
             HTTPS + CORS
                     │
        ┌────────────▼──────────────────┐
        │  /api/mcp (Streamable HTTP)   │
        │  - auth: API key OR OAuth     │
        │  - 100 req/hr rate limit      │
        │  - 30-min session TTL         │
        └────────────┬──────────────────┘
                     │
        ┌────────────▼──────────────────┐
        │  buildMcpServer(orgId)         │
        │  src/lib/agent/                │
        │    mcp-server-builder.ts       │
        └────────────┬──────────────────┘
                     │
        ┌────────────▼──────────────────┐
        │  TOOL_EXECUTOR_MAP             │
        │  65 executors, org-scoped      │
        │  src/lib/agent/event-tools.ts │
        └────────────┬──────────────────┘
                     │
        ┌────────────▼──────────────────┐
        │  PostgreSQL via Prisma         │
        └───────────────────────────────┘
```

Every tool:
- Resolves the target entity via `findFirst({ where: { id, event: { organizationId } } })` or equivalent cross-tenant safety
- Writes `AuditLog` rows with `changes.source: "mcp"` so agent-initiated changes are traceable

## Examples

### Claude.ai — end-to-end event creation

```
User: "Create a cardiology summit for June 1-3 in Dubai"
→ create_event { name: "Cardiology Summit 2026", startDate: "2026-06-01T00:00:00Z", endDate: "2026-06-03T23:59:59Z", city: "Dubai", country: "United Arab Emirates" }

User: "Add Early Bird Physician and Student ticket types"
→ create_ticket_type { eventId, name: "Early Bird Physician" }
→ create_ticket_type { eventId, name: "Student" }

User: "Dr. Sarah Mitchell from Dubai Health Authority is speaking"
→ create_speaker { eventId, email: "sarah.mitchell@dha.ae", firstName: "Sarah", lastName: "Mitchell", title: "DR", organization: "Dubai Health Authority" }

User: "Who hasn't paid yet?"
→ list_unpaid_registrations { eventId }

User: "What's the state of the event?"
→ get_event_dashboard { eventId }
```

### Python MCP client

```python
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

async with streamablehttp_client(
    "https://events.meetingmindsgroup.com/api/mcp",
    headers={"x-api-key": "mmg_your_key"}
) as (read, write, _):
    async with ClientSession(read, write) as session:
        await session.initialize()
        tools = await session.list_tools()
        result = await session.call_tool("get_event_dashboard", {"eventId": "cmn..."})
        print(result)
```

### Raw curl (for testing / debugging)

```bash
# List events
curl -s -X POST https://events.meetingmindsgroup.com/api/mcp \
  -H 'x-api-key: mmg_your_key' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_events","arguments":{}},"id":1}'

# Note: you must initialize the session first — see "Direct HTTP" section above
```

## Safety rails

- **No hard deletes** via MCP. Everything destructive is soft-delete (e.g., `delete_promo_code` flips `isActive: false`) or requires dashboard interaction.
- **No financial movement**. `update_invoice_status: REFUNDED` is DB-only — Stripe refunds stay dashboard-only.
- **File uploads (.docx templates, media) stay dashboard-only** — JSON-RPC transport isn't a good fit for binary blobs.
- **Cross-org isolation enforced**. Every tool scopes by `organizationId` from the auth context. A key from org A literally cannot touch org B's data.
- **Registration is open, approval is not**. `/api/mcp/oauth/register` is unauthenticated by RFC 7591 design, but a `client_id` grants nothing: every path to data runs through one ADMIN/ORGANIZER approving the `/mcp-authorize` screen, which names the destination the code will be sent to. See **[MCP_SECURITY.md](MCP_SECURITY.md)**.

## Deferred / not yet implemented

- **Reviewer assignment + abstract scoring** — needs new `AbstractReviewer` + `AbstractScore` schema tables (Sprint B).
- **Bulk creates** (`create_speakers_bulk`, `create_registrations_bulk`) — useful for CSV-style imports via Claude, not yet wrapped.
- **Hard deletes** — intentionally deferred as safety rail.
- **Webhooks / real-time events** — separate architectural lift.
- **Budget & Procurement (Phase 1, September 14, 2026; the module has been on in production since the same day)**: the read tools `list_budgets`, `get_budget`, `list_spend_requests`, `list_commitments` and, since September 22, 2026, `list_budget_categories` and `list_budget_templates` exist in the code but are NOT in the count above because they register only while `PROCUREMENT_MODULE_ENABLED` is on and only for an OAuth grant whose user may read the module (SUPER_ADMIN, ADMIN, ORGANIZER, MEMBER). **The three budget WRITES (`create_budget`, `add_budget_lines`, `replace_budget_lines`, September 22, 2026) are in-app only:** they register for the Event Agent inside EA-SYS, where the acting person is the signed-in user with a role that may author budgets, and never on this MCP door, whose context carries a role but not a person (the same reason `create_spend_request` is deferred). Package 0.4.39 → 0.4.40 for the two new reads: connected clients reconnect. An API key never sees them: procurement is a per-person surface and a key has nobody behind it, the same rule the HR module applies. With the flag on, an OAuth client sees 120 tools (114 plus the six reads) and must reconnect after each change. Registered from inside the module (`src/procurement/agent-tools.ts`), the CRM pattern. **Revenue and margin (September 17, 2026):** `get_budget` appends the budget's Revenue and margin section (planned and actual per income account, not itemised on won deals, products with no income account, amounts not counted for having no fixed rate, planned and forecast margin, the target) and `list_budgets` shows planned revenue and the target margin, both only for a role with finance sight (every reading role today; the check stays for a narrower role later). Package 0.4.33 → 0.4.34: connected clients reconnect to see the new descriptions.

See `docs/MCP_AUDIT_RESPONSE.html` for the full post-audit status and Sprint B planning.

## Further reading

- **`docs/MCP_SECURITY.md`**: can an external agent reach us, and are we protected. Doors, gates, the Aug 2026 audit, and the who-has-access runbook
- **`docs/MCP_OAUTH.html`** — OAuth 2.1 architecture + claude.ai connection flow (local-only, not in git)
- **`docs/MCP_AUDIT_RESPONSE.html`** — Structured response to external audit + Sprint B roadmap
- **`CLAUDE.md`** — Full feature index + recent changes
- **MCP spec** — [modelcontextprotocol.io](https://modelcontextprotocol.io)
