/**
 * Real-data enrichment for email previews / test sends.
 *
 * `buildEventPreviewVariables` (src/lib/email.ts) is a sync, pure builder —
 * it maps the event row the preview routes already fetched plus static
 * samples. This module is the ASYNC layer on top: it pulls the event data
 * that lives behind extra queries (sessions + Zoom, abstracts, a
 * representative speaker's presentation context) so previews render ACTUAL
 * event data wherever a real source exists (owner request, July 17 2026).
 *
 * What deliberately STAYS a representative sample, because no honest real
 * value exists for a generic preview:
 *   - per-recipient minted links (rsvpLink, agreementLink, agreementBlock —
 *     minting real tokens for a preview would rotate or leak live
 *     credentials). surveyLink is minted nowhere either, but previews as the
 *     event's non-saving survey preview page (buildEventPreviewVariables);
 *   - payment artifacts (amount, paymentReference, receiptBlock — they
 *     belong to one specific Stripe payment);
 *   - certificate serials (not issued yet at preview time);
 *   - entryBarcode (the real one is a cid-attached PNG; previews can't
 *     carry inline attachments);
 *   - per-abstract decision fields (reviewNotes, reviewScore, newStatus),
 *     EXCEPT when the preview is of a send to abstract authors: the email
 *     dialog names its audience and the preview is then the first email that
 *     send would produce (`previewAbstractEmailVars` in bulk-email.ts).
 *
 * Returned keys are spread into `buildEventPreviewVariables`'s `extra`
 * (before caller-typed subject/message, which must win last). Keys are only
 * present when real data exists — otherwise the samples stand.
 */
import { db } from "./db";
import { apiLogger } from "./logger";
import { resolveTimezone, formatDateInTz, formatTimeInTz, tzLabel } from "./event-time";
import { buildSpeakerEmailContext } from "./speaker-agreement";
import { buildAbstractManagementLink } from "./abstract-notifications";
import { webinarRecordingBlock, webinarRecordingShown } from "./webinar";
import { replayEmailUrl, replayPageUrl, sessionReplayKind } from "./webinar/replay";
import { RUNNING_BUILT_IN_ROLES } from "@/lib/session-roles";
import { profileFormAsksVars, readEventProfileItems } from "@/lib/speaker-profile/constants";

export async function buildRealPreviewOverrides(
  eventId: string,
): Promise<Partial<Record<string, string | number>>> {
  try {
    const [event, speakerWithSessions, moderatorSpeaker] = await Promise.all([
      db.event.findUnique({
        where: { id: eventId },
        select: {
          slug: true,
          timezone: true,
          eventType: true,
          settings: true,
          eventSessions: {
            orderBy: { startTime: "asc" },
            take: 1,
            select: {
              id: true,
              name: true,
              startTime: true,
              endTime: true,
              status: true,
              location: true,
              zoomMeeting: {
                select: { recordingStatus: true, recordingUrl: true },
              },
            },
          },
          abstracts: {
            orderBy: { createdAt: "desc" },
            take: 3,
            select: { title: true },
          },
          _count: { select: { abstracts: true } },
        },
      }),
      db.speaker.findFirst({
        where: { eventId, sessions: { some: {} } },
        select: { id: true },
      }),
      db.speaker.findFirst({
        // {{moderatorDetails}} covers chairs too (July 30, 2026), so a
        // chairs-only event still gets a real representative run-sheet.
        where: { eventId, sessions: { some: { role: { in: RUNNING_BUILT_IN_ROLES } } } },
        select: { id: true },
      }),
    ]);
    if (!event) return {};

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";

    const overrides: Partial<Record<string, string | number>> = {
      loginLink: `${appUrl}/e/${event.slug}/login`,
      // Same static URL the real reviewer notifies build (abstract-reviewer-notify.ts).
      reviewLink: `${appUrl}/login?callbackUrl=${encodeURIComponent("/my-reviews")}`,
      // The REAL "View Your Abstract" destination, from the one builder both
      // abstract senders use. Not per-recipient and not a minted secret, so
      // unlike the survey/agreement links it can be shown truthfully. This
      // CTA's whole purpose is where it goes, which a sample "#" hides.
      managementLink: buildAbstractManagementLink(event.slug),
      // What this event's profile form asks its speakers for, so a preview
      // with no speaker chosen lists what the send will (a fixed sample said
      // "photo and presentation" while every speaker was sent five lines). A
      // speaker's own list still wins in the one-speaker preview.
      ...profileFormAsksVars(readEventProfileItems(event.settings)),
    };

    const session = event.eventSessions[0];
    if (session) {
      const tz = resolveTimezone(event.timezone);
      const start = new Date(session.startTime);
      overrides.sessionName = session.name;
      overrides.sessionStart = `${formatDateInTz(start, tz)}, ${formatTimeInTz(start, tz)} ${tzLabel(start, tz)}`;
      overrides.sessionDetails = [session.name, session.location].filter(Boolean).join(" - ");
      // The real attendee join path — OUR gated session page, never the raw
      // Zoom link (same construction as bulk-email's webinar enrichment).
      overrides.joinUrl = `${appUrl}/e/${event.slug}/session/${session.id}`;
      overrides.webinarDate = start.toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: tz,
      });
      overrides.webinarTime = `${formatTimeInTz(start, tz)} ${tzLabel(start, tz)}`;

      // Zoom-backed blocks reflect the REAL state only when a Zoom meeting is
      // attached; otherwise the generic samples stand (previewing a webinar
      // template on a session with no Zoom would otherwise show nothing).
      if (session.zoomMeeting) {
        // Always empty, exactly like the real send: attendees are never sent the Zoom passcode (Nov 5, 2026).
        overrides.passcodeBlock = "";
        // The organiser's recording switch applies to webinars, as in the real send.
        const recordingShown = event.eventType !== "WEBINAR" || webinarRecordingShown(event.settings);
        // Which replay, by the one rule the real send uses (webinar/replay.ts).
        // The replay page exists for WEBINAR events only (as in the real send).
        const replayPage = event.eventType === "WEBINAR" ? replayPageUrl(appUrl, eventId) : "";
        const replayKind = sessionReplayKind({
          eventType: event.eventType,
          settings: event.settings,
          session,
          recordingStatus: session.zoomMeeting.recordingStatus,
        });
        const recordingUrl = replayEmailUrl(replayKind, replayPage, session.zoomMeeting.recordingUrl);
        overrides.recordingBlock = webinarRecordingBlock(recordingShown, recordingUrl, "html", replayPage);
        overrides.recordingBlockText = webinarRecordingBlock(recordingShown, recordingUrl, "text", replayPage);
      }
    }

    if (event.abstracts.length) {
      overrides.abstractTitle = event.abstracts[0].title;
      // Same joiner the presenter agreement uses (presenter-agreement.ts).
      overrides.abstractTitles = event.abstracts.map((a) => a.title).join("; ");
    }
    if (event._count.abstracts > 0) overrides.abstractCount = event._count.abstracts;

    // A representative speaker's REAL presentation block (sessions / topics /
    // time windows) and a representative MODERATOR's real run-sheet. Real
    // sends render each recipient's own — the preview shows the first
    // matching speaker's as actual-data representative. One context call
    // when the same person fills both roles.
    if (speakerWithSessions) {
      const ctx = await buildSpeakerEmailContext(eventId, speakerWithSessions.id);
      if (ctx?.presentationDetails) {
        overrides.presentationDetails = ctx.presentationDetails;
        overrides.presentationDetailsText = ctx.presentationDetailsText;
      }
      if (moderatorSpeaker?.id === speakerWithSessions.id && ctx?.moderatorDetails) {
        overrides.moderatorDetails = ctx.moderatorDetails;
        overrides.moderatorDetailsText = ctx.moderatorDetailsText;
      }
    }
    if (moderatorSpeaker && moderatorSpeaker.id !== speakerWithSessions?.id) {
      const modCtx = await buildSpeakerEmailContext(eventId, moderatorSpeaker.id);
      if (modCtx?.moderatorDetails) {
        overrides.moderatorDetails = modCtx.moderatorDetails;
        overrides.moderatorDetailsText = modCtx.moderatorDetailsText;
      }
    }

    return overrides;
  } catch (err) {
    // A preview must never fail because enrichment did — samples still render.
    apiLogger.warn({ err, eventId, msg: "email-preview:real-overrides-failed" });
    return {};
  }
}
