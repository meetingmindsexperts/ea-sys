/**
 * Badge geometry: how big the badge is, and where it sits on the A4 sheet.
 *
 * WHY THIS EXISTS. Until Aug 25 2026 the badge was a fixed 288x216pt block
 * (4"x3") hard-centred on the page, with exactly one organiser control:
 * `Event.badgeVerticalOffset`. That is fine for one tenant who standardised on
 * one stock. It is unusable for a second tenant whose badge holders are a
 * different size, and no amount of *alignment* fixes that, because alignment
 * only matters when you are printing onto pre-cut stock and stock size is
 * exactly the thing that varies.
 *
 * WHERE IT IS STORED. `Event.settings.badge`, not new columns. The house
 * pattern for feature config is the settings blob (`settings.webinar`,
 * `settings.sponsors`, `settings.abstractLimits`, `settings.groupRegistration`),
 * it needs no migration, and `updateEventSettings` already gives an atomic
 * locked merge so a concurrent writer cannot clobber it.
 *
 * The legacy `badgeVerticalOffset` COLUMN is folded in here on read rather
 * than left as a second source of truth. `readBadgeLayout` is the only place
 * that resolves it, so the two cannot drift: the column is the fallback, the
 * blob wins once an organiser saves.
 *
 * UNITS. Sizes are stored in POINTS, the unit pdfkit draws in, so nothing is
 * converted at render time. The UI presents millimetres, because print stock
 * is quoted in mm everywhere outside the US. Offsets stay in POINTS because
 * `badgeVerticalOffset` has always been points and someone has already
 * calibrated a printer against that number — silently reinterpreting it as mm
 * would move every existing badge by a factor of 2.8.
 */

import { isUploadOrHttpsUrl } from "@/lib/safe-image-url";

/** The original hardcoded badge. Every default below reproduces it exactly. */
export const BASE_BADGE_W = 288; // 4 inches
export const BASE_BADGE_H = 216; // 3 inches

/** A4 in points. */
export const A4_W = 595.28;
export const A4_H = 841.89;

/** Default distance from the top of the sheet, before the organiser's nudge. */
export const BASE_TOP_MARGIN = 36; // 0.5 inch

/** Interior padding at the base size. Scales with the badge. */
export const BASE_MARGIN = 20;

export type BadgeAlign = "left" | "center" | "right";

/**
 * How the entry barcode and the DTCM compliance QR share the badge.
 *
 * `stacked` is how the badge has always printed: the barcode spans the full
 * content width in its own band, and the QR sits in a separate band below the
 * bottom row. `side-by-side` puts them on one row, which reclaims the vertical
 * space the QR band costs on a short badge.
 *
 * The trade is real and the settings card says so, with the measured number
 * rather than the intuitive one: the QR is 40pt square plus an 8pt gap, so a
 * default 4in badge goes from an ~80mm row to ~64mm (the bars themselves from
 * about 71mm to 64mm). That is a cost, not a halving, and it still clears the
 * ~50mm a desk scanner wants, but a badge narrower than about 80mm crosses the
 * line (MIN_SCANNABLE_BARCODE_PT).
 * The organiser is warned, never blocked.
 *
 * It only changes anything when a QR is ACTUALLY drawn, i.e. a DTCM-flagged
 * event and a registration that has an imported code. Everything else keeps
 * the full-width barcode, so a batch is not needlessly narrowed for a symbol
 * that is not there.
 */
export type BadgeBarcodeArrangement = "stacked" | "side-by-side";

/** Where the registration number prints, as an offset from the badge's top. */
export const badgeSerialTop = (sy: number): number => SERIAL_TOP * sy;

/**
 * Interior geometry for the barcode row, in BASE points (288x216).
 *
 * Named constants rather than literals buried in the renderer because the
 * "too narrow to scan" warning has to compute the same widths. See
 * `resolveBarcodeRow`.
 */
const BARCODE_BAND_TOP = 95;
const BARCODE_BAND_H = 40;
/** Inset the barcode gets on each side, inside the content width. */
const BARCODE_INSET = 10;
/**
 * Registration number, in its own band ABOVE the name (owner, Aug 26 2026).
 *
 * Two previous homes, and the reason it moved twice is worth keeping. It began
 * flush left on the bottom row opposite the role; on Aug 25 it moved directly
 * under the name at +58, because it identifies the person and belongs with
 * their name. That put it inside the name's own band: the name is allowed to
 * WRAP, and a name that wrapped printed its second line straight through the
 * number. The preview's deliberately long sample name showed it immediately.
 *
 * Above the name is the fix, and it is better than a smaller name: the number
 * stops competing for the name's vertical space entirely, which is what buys
 * the name a genuine second line (30..72, two 18pt lines fit). Centred rather
 * than in a corner, because the real workflow is OVERPRINTING a blank window
 * on pre-printed stock, and a corner is the part most likely to fall outside
 * that window.
 */
const SERIAL_TOP = 14;

/**
 * The name's band, and the organisation / country line beneath it.
 *
 * NAME_BAND_H is DERIVED, not a literal: it is exactly the space between the
 * name's top and the line below it, so the name can spend its budget however
 * the organiser's chosen font size implies (one large line, or two smaller
 * ones) and can never spill past it. pdfkit ellipsises at the boundary.
 *
 * That derivation is the actual guard. Before it the name was given a fixed
 * 48pt of height inside a 42pt gap, which is how a wrapped line ended up on
 * top of its neighbours.
 */
const NAME_TOP = 30;
const DETAIL_TOP = 72;
const NAME_BAND_H = DETAIL_TOP - NAME_TOP;

/** Where the name starts, and how much vertical space it may occupy. */
export const badgeNameTop = (sy: number): number => NAME_TOP * sy;
export const badgeNameBandH = (sy: number): number => NAME_BAND_H * sy;
/** The organisation / country line. */
export const badgeDetailTop = (sy: number): number => DETAIL_TOP * sy;
/** Top of the QR band in `stacked` — below the bottom row, so nothing moves. */
const DTCM_BAND_TOP = 172;
/** Square. approx 14mm at base size: QR v3 modules approx 0.48mm, scannable. */
const DTCM_QR_SIDE = 40;
/** Breathing room between the two symbols when they share a row. */
const BARCODE_QR_GAP = 8;

/**
 * Which elements print.
 *
 * WHY THIS IS NEEDED, and it is not the case the original renderer imagined.
 * The real-world workflow is OVERPRINTING: a designer supplies pre-printed
 * stock carrying the event branding, sponsor logos and any QR codes, and we
 * print only the personalisation into a fixed blank window. A live MM Group
 * badge (UAE Rare Disease Congress 2025) carries exactly three lines from us —
 * name, organisation, role — and none of the country, entry barcode,
 * registration number or compliance QR the renderer draws by default.
 *
 * The border matters most of all: on overprinted stock a dashed grey rectangle
 * lands across someone's finished design.
 *
 * Every flag defaults to TRUE, reproducing the badge as it has always printed,
 * so this is opt-out per event and no existing event changes.
 */
export interface BadgeFields {
  /** Dashed cutting guide. Turn OFF when overprinting pre-printed stock. */
  border: boolean;
  name: boolean;
  /** Employer / institution. Absent from the original renderer entirely. */
  organization: boolean;
  country: boolean;
  barcode: boolean;
  registrationNumber: boolean;
  badgeType: boolean;
}

export const DEFAULT_BADGE_FIELDS: BadgeFields = {
  border: true,
  name: true,
  // The one field that defaults OFF: it has never rendered, so switching it on
  // for everyone would silently change every existing event's badge.
  organization: false,
  country: true,
  barcode: true,
  registrationNumber: true,
  badgeType: true,
};

/**
 * The badge role whose badges can print a different set of fields (owner,
 * Oct 20, 2026: "turn off barcode for exhibitors, turn on organisation for
 * exhibitors, and the reverse for delegates"). Matched on
 * `Registration.badgeType`, the role printed on the card, ignoring case and
 * surrounding spaces, so it follows the person whatever registration type
 * they are on.
 */
export const EXHIBITOR_BADGE_ROLE = "Exhibitor";

export function isExhibitorBadge(badgeType: string | null | undefined): boolean {
  return (badgeType ?? "").trim().toLowerCase() === EXHIBITOR_BADGE_ROLE.toLowerCase();
}

/**
 * A registration on the registration type named "Exhibitor" (ignoring case and
 * the spaces around it, so "Exhibitors" is not it) gets the Exhibitor badge
 * type (owner, Oct 26, 2026), which replaces the badge type it had: before
 * this, an exhibitor whose badge type was left blank printed DELEGATE and got
 * the delegate field set. Spread into the write wherever a registration is
 * created or changes type:
 *   data: { ticketTypeId, ...exhibitorBadgeData(ticketType.name) }
 *
 * WHEN it applies (review M2, owner-confirmed): on arriving at the type, not on
 * every save. Someone already on Exhibitor whose badge an organiser then sets
 * to something else by hand keeps that choice: the edit does not change type,
 * so nothing here runs. Completing a registration link is an arrival (the
 * person confirms their type), so it applies there even when the type stays.
 * Moving OFF the type leaves the badge type alone, so a hand-set Exhibitor on
 * another type (a sponsor's rep on Allied Health) is never wiped. Rows that
 * reached the type earlier print as Exhibitor anyway (printedBadgeType).
 */
export function exhibitorBadgeData(ticketTypeName: string | null | undefined): { badgeType?: string } {
  return isExhibitorBadge(ticketTypeName) ? { badgeType: EXHIBITOR_BADGE_ROLE } : {};
}

/**
 * The badge type a badge PRINTS with: the stored one, or Exhibitor when it is
 * blank and the person is on the Exhibitor registration type. Covers the
 * registrations that reached that type before exhibitorBadgeData existed
 * (review M1, Oct 26, 2026), without touching their rows. A badge type that
 * is set, even by hand to something else, always wins.
 */
export function printedBadgeType(badgeType: string | null | undefined, ticketTypeName: string | null | undefined): string | null {
  if (badgeType?.trim()) return badgeType;
  return isExhibitorBadge(ticketTypeName) ? EXHIBITOR_BADGE_ROLE : null;
}

/**
 * The fields that print on THIS person's badge: the exhibitor set for an
 * exhibitor when the event has one, otherwise the event's own set. The one
 * place the choice is made, for the renderer, the preview and the warning.
 */
export function fieldsForBadge(layout: BadgeLayout, badgeType: string | null | undefined): BadgeFields {
  if (layout.exhibitorFields && isExhibitorBadge(badgeType)) return layout.exhibitorFields;
  return layout.fields;
}

/**
 * Type sizes, in points at the BASE badge size. Scaled by `sf` at render time
 * like every other font on the badge.
 *
 * Organiser-controlled (owner, Aug 26 2026) rather than auto-fitted. The
 * alternative considered was shrinking a long name until it fit one line,
 * which is what a badge designer does by hand — but it takes the decision away
 * from the person holding the printed stock, and the trade between "one big
 * line, truncated" and "two smaller lines, complete" is theirs to make. The
 * band derivation above means either choice stays inside its space.
 *
 * Organisation and country share one line and each has its own size (owner,
 * Nov 27, 2026: "separate org and country font size"). Until then they shared
 * one, stored as `detail`: an event that saved that reads it for both, so it
 * prints what it printed. Both default to 10, the size country has always
 * printed at.
 *
 * The registration number is deliberately NOT here. It is a small corner-style
 * marker in its own band, not a design element, and a control for it would be
 * a fourth input on a card that already has plenty.
 */
export interface BadgeFontSizes {
  name: number;
  /** On the line under the name, before the country. */
  organization: number;
  /** On the same line, after the organisation. */
  country: number;
  badgeType: number;
}

export const DEFAULT_BADGE_FONT_SIZES: BadgeFontSizes = {
  name: 18,
  organization: 10,
  country: 10,
  badgeType: 20,
};

/** Below 6pt nothing is legible in print; above 48 nothing fits the band. */
const MIN_FONT_PT = 6;
const MAX_FONT_PT = 48;

export interface BadgeLayout {
  widthPt: number;
  heightPt: number;
  align: BadgeAlign;
  /** Nudge, in points, applied after alignment. Negative moves left/up. */
  offsetXPt: number;
  offsetYPt: number;
  /** Entry barcode vs DTCM QR placement. Defaults to the historical layout. */
  barcodeArrangement: BadgeBarcodeArrangement;
  /**
   * The widest the entry barcode may print, in points, or null to fill its
   * row as it always has (owner, Nov 27, 2026: "give control to organizer").
   * It can only make the barcode smaller: a number wider than the row changes
   * nothing, so the barcode can never run into the name or the role.
   */
  barcodeMaxWidthPt: number | null;
  fields: BadgeFields;
  /**
   * What prints on an EXHIBITOR's badge, or null when exhibitors print like
   * everyone else (the default, so no existing event changes). The border is
   * always the event's: it belongs to the sheet of stock, not to the person.
   */
  exhibitorFields: BadgeFields | null;
  fontSizes: BadgeFontSizes;
}

export const DEFAULT_BADGE_LAYOUT: BadgeLayout = {
  widthPt: BASE_BADGE_W,
  heightPt: BASE_BADGE_H,
  align: "center",
  offsetXPt: 0,
  offsetYPt: 0,
  // The historical layout. Anything else would silently re-print every
  // existing event's badge the moment this shipped.
  barcodeArrangement: "stacked",
  barcodeMaxWidthPt: null,
  fields: DEFAULT_BADGE_FIELDS,
  exhibitorFields: null,
  fontSizes: DEFAULT_BADGE_FONT_SIZES,
};

/**
 * Per-field read, so one bad key cannot switch off the whole badge. A missing
 * key takes `fallback`: the defaults for the event's set, the event's own set
 * for the exhibitor one.
 */
function readFields(raw: unknown, fallback: BadgeFields = DEFAULT_BADGE_FIELDS): BadgeFields {
  const blob =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const flag = (k: keyof BadgeFields): boolean =>
    typeof blob[k] === "boolean" ? (blob[k] as boolean) : fallback[k];

  return {
    border: flag("border"),
    name: flag("name"),
    organization: flag("organization"),
    country: flag("country"),
    barcode: flag("barcode"),
    registrationNumber: flag("registrationNumber"),
    badgeType: flag("badgeType"),
  };
}

/** Per-field read, matching readFields: one bad number cannot resize the rest. */
function readFontSizes(raw: unknown): BadgeFontSizes {
  const blob =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  // `legacy`: the one size organisation and country shared, for an event saved before they had their own.
  const size = (k: keyof BadgeFontSizes, legacy?: "detail"): number => {
    const v = num(blob[k]) ?? (legacy ? num(blob[legacy]) : null);
    return v === null ? DEFAULT_BADGE_FONT_SIZES[k] : clamp(v, MIN_FONT_PT, MAX_FONT_PT);
  };
  return {
    name: size("name"),
    organization: size("organization", "detail"),
    country: size("country", "detail"),
    badgeType: size("badgeType"),
  };
}

/**
 * Bounds. Width and height are capped to the sheet so a typo cannot produce a
 * badge that renders off-page; offsets keep the +/-200pt range the vertical
 * offset has always had, which is ~70mm of travel in each direction.
 */
const MIN_SIDE_PT = 80; // ~28mm — below this the barcode stops being scannable
const MAX_OFFSET_PT = 200;
/** 20mm, as the settings card offers it. The scan warning speaks long before this. */
const MIN_BARCODE_W_PT = 56.69;

const ALIGNMENTS: readonly BadgeAlign[] = ["left", "center", "right"];
const ARRANGEMENTS: readonly BadgeBarcodeArrangement[] = ["stacked", "side-by-side"];

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Resolve the effective layout for an event.
 *
 * Defensive by construction: a corrupt or partial `settings.badge` falls back
 * per FIELD, not wholesale, so one bad number cannot take the other four down
 * (the `readAbstractLimits` rule). A badge that renders at the default size is
 * a recoverable annoyance; one that fails to render stops the desk.
 */
export function readBadgeLayout(event: {
  settings?: unknown;
  badgeVerticalOffset?: number | null;
}): BadgeLayout {
  const settings = event.settings;
  const raw =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>).badge
      : null;
  const blob =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const align = ALIGNMENTS.includes(blob.align as BadgeAlign)
    ? (blob.align as BadgeAlign)
    : DEFAULT_BADGE_LAYOUT.align;

  // Anything that is not exactly one of the two known strings resolves to the
  // historical layout. Same direction as every other reader here: a badge that
  // prints as it always did is a recoverable annoyance, one that rearranges
  // itself because a key got corrupted is a reprint of the whole batch.
  const barcodeArrangement = ARRANGEMENTS.includes(blob.barcodeArrangement as BadgeBarcodeArrangement)
    ? (blob.barcodeArrangement as BadgeBarcodeArrangement)
    : DEFAULT_BADGE_LAYOUT.barcodeArrangement;

  // The legacy column is the fallback for the vertical nudge ONLY, and only
  // until an organiser saves the new form. One reader, so no drift.
  const legacyOffsetY = num(event.badgeVerticalOffset) ?? 0;
  const fields = readFields(blob.fields);

  return {
    widthPt: clamp(num(blob.widthPt) ?? BASE_BADGE_W, MIN_SIDE_PT, A4_W),
    heightPt: clamp(num(blob.heightPt) ?? BASE_BADGE_H, MIN_SIDE_PT, A4_H),
    align,
    offsetXPt: clamp(num(blob.offsetXPt) ?? 0, -MAX_OFFSET_PT, MAX_OFFSET_PT),
    offsetYPt: clamp(
      num(blob.offsetYPt) ?? legacyOffsetY,
      -MAX_OFFSET_PT,
      MAX_OFFSET_PT,
    ),
    barcodeArrangement,
    barcodeMaxWidthPt: readBarcodeMaxWidth(blob.barcodeMaxWidthPt),
    fields,
    exhibitorFields: readExhibitorFields(blob.exhibitorFields, fields),
    fontSizes: readFontSizes(blob.fontSizes),
  };
}

/** Not a number, zero or negative means no width was set: the barcode prints as it always has. */
function readBarcodeMaxWidth(raw: unknown): number | null {
  const pt = num(raw);
  return pt === null || pt <= 0 ? null : clamp(pt, MIN_BARCODE_W_PT, A4_W);
}

/** Present as an object means "exhibitors print differently"; anything else is off. */
function readExhibitorFields(raw: unknown, fields: BadgeFields): BadgeFields | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return { ...readFields(raw, fields), border: fields.border };
}

function badgeAlignX(layout: BadgeLayout): number {
  if (layout.align === "left") return 0;
  if (layout.align === "right") return A4_W - layout.widthPt;
  return (A4_W - layout.widthPt) / 2;
}

/**
 * Top-left corner of the badge on the sheet.
 *
 * `left` and `right` mean flush to the page edge, which is what "align to the
 * A4 page" says. Most printers cannot image within ~5mm of the edge, so the
 * nudge exists to pull it back in; the UI says so and the preview shows it.
 * Choosing a hidden safety margin instead would mean "left" quietly did not
 * mean left, which is worse than a clipped preview that explains itself.
 */
export function resolveBadgeOrigin(layout: BadgeLayout): { x: number; y: number } {
  const alignX = badgeAlignX(layout);

  return {
    x: alignX + layout.offsetXPt,
    y: BASE_TOP_MARGIN + layout.offsetYPt,
  };
}

/**
 * How to scale the interior, which is laid out against absolute offsets from
 * the badge's top-left (name at +30, barcode at +95, the bottom row at +145,
 * the DTCM band at +172) and was tuned for 288x216.
 *
 * Positions scale on their own axis so the content fills the badge. FONTS and
 * images scale on the SMALLER of the two, so a badge that is wide and short
 * cannot push 20pt type off the bottom. At the default size all three are
 * exactly 1, which is what makes this change invisible to every existing
 * event: multiplying by 1 returns the identical number, not a near one.
 */
export interface BadgeScale {
  sx: number;
  sy: number;
  /** For type sizes, image fits and margins. */
  sf: number;
}

export function badgeScale(layout: BadgeLayout): BadgeScale {
  const sx = layout.widthPt / BASE_BADGE_W;
  const sy = layout.heightPt / BASE_BADGE_H;
  return { sx, sy, sf: Math.min(sx, sy) };
}

/** Points to millimetres, for the settings UI. */
export const ptToMm = (pt: number): number => pt * 0.352777778;

/**
 * Millimetres to points, ROUNDED to 1/100th of a point.
 *
 * The rounding is load-bearing, not tidiness. The settings form works in mm,
 * so the default 4" badge round-trips as 101.6mm -> 287.9999998185827pt. That
 * is visually identical and quietly fatal: `badgeScale` would return
 * 0.99999999 instead of 1, every interior offset would shift by a fraction of
 * a point, and the guarantee that an untouched event prints exactly what it
 * always printed would be gone. The unit tests could not see it because they
 * build layouts directly and never pass through the form.
 *
 * 0.01pt is 0.0035mm, far below what any printer resolves.
 */
export const mmToPt = (mm: number): number => Math.round((mm / 0.352777778) * 100) / 100;

/**
 * Where the entry barcode and the DTCM QR sit inside the badge, as offsets
 * from the badge's top-left corner.
 *
 * ONE function, because the renderer draws these and the "too narrow to scan"
 * warning has to predict them. Before this, the warning re-stated the
 * renderer's width expression in a second place under a comment asking the
 * next person to keep them in sync, which is precisely the shape that drifts —
 * and a warning that has drifted from the renderer is worse than no warning,
 * because it tells the organiser their badge is fine when it is not.
 *
 * `hasDtcm` means "a QR will actually be drawn on THIS badge", not "this event
 * collects DTCM codes". A flagged event still prints full-width bars for a
 * registration whose code was never imported, and for one whose QR failed to
 * rasterise, because narrowing the barcode to make room for a symbol that is
 * not there costs scannability for nothing.
 */
export interface BarcodeRowGeometry {
  /** Offsets from the badge origin, in points. */
  barcodeDx: number;
  barcodeDy: number;
  barcodeW: number;
  barcodeH: number;
  /** Set when the organiser's width narrowed the box: the image is then centred in the band's height. */
  barcodeVCentred?: true;
  qrDx: number;
  qrDy: number;
  qrSize: number;
}

type BarcodeBox = Pick<BarcodeRowGeometry, "barcodeDx" | "barcodeDy" | "barcodeW" | "barcodeH" | "barcodeVCentred">;

/**
 * The organiser's own barcode width, applied to the box the row gives it.
 *
 * Only the WIDTH narrows; the band keeps its height. The renderer fits the
 * barcode image inside the box keeping its shape, and a barcode is about five
 * times as wide as it is tall, so a box narrowed in both directions stayed
 * limited by its height and printed the bars about 12% narrower than the
 * number typed (review of 85ad14ed). With the height left alone the width is
 * what limits, so the bars print at the width typed, and the image is centred
 * in the band instead. The box stays centred where the full one was, so the
 * QR and everything else keep their places. With no width set, or one wider
 * than the row, the box comes back untouched.
 */
function cappedBarcode(layout: BadgeLayout, box: BarcodeBox): BarcodeBox {
  const cap = layout.barcodeMaxWidthPt;
  if (cap == null || cap >= box.barcodeW) return box;
  return { ...box, barcodeDx: box.barcodeDx + (box.barcodeW - cap) / 2, barcodeW: cap, barcodeVCentred: true };
}

export function resolveBarcodeRow(
  layout: BadgeLayout,
  hasDtcm: boolean,
): BarcodeRowGeometry {
  const { sx, sy, sf } = badgeScale(layout);
  const margin = BASE_MARGIN * sf;
  const contentW = layout.widthPt - margin * 2;

  const barcodeDx = margin + BARCODE_INSET * sx;
  const barcodeDy = BARCODE_BAND_TOP * sy;
  const barcodeH = BARCODE_BAND_H * sy;
  const fullW = contentW - BARCODE_INSET * 2 * sx;

  const qrSize = DTCM_QR_SIDE * sf;

  if (layout.barcodeArrangement !== "side-by-side" || !hasDtcm) {
    return {
      ...cappedBarcode(layout, { barcodeDx, barcodeDy, barcodeW: fullW, barcodeH }),
      // CENTRED (owner, Aug 25 2026). It used to flush right, and my argument
      // for that was that the QR should not appear to jump sideways when the
      // arrangement is flipped. That does not survive contact with the two
      // layouts: stacked is a column of centred symbols, so a QR hanging off
      // one edge reads as misaligned rather than as deliberate. Side by side
      // keeps it right, because there it is one end of a row.
      qrDx: (layout.widthPt - qrSize) / 2,
      qrDy: DTCM_BAND_TOP * sy,
      qrSize,
    };
  }

  // One end of a row, so flush to the content area's right edge.
  const qrDx = layout.widthPt - margin - qrSize;

  return {
    // Never negative: a badge narrow enough for the QR to eat the whole row
    // clamps to zero rather than asking pdfkit to fit a negative box.
    ...cappedBarcode(layout, { barcodeDx, barcodeDy, barcodeW: Math.max(0, fullW - qrSize - BARCODE_QR_GAP * sx), barcodeH }),
    qrDx,
    // Centred against the barcode band so the two read as one row rather than
    // as a symbol with something floating beside it.
    qrDy: barcodeDy + (barcodeH - qrSize) / 2,
    qrSize,
  };
}

/**
 * Printed width of the entry barcode, in points.
 *
 * Derived from `resolveBarcodeRow`, the same function the renderer draws with.
 *
 * `hasDtcm` defaults to false so the historical question ("how wide are the
 * bars on an ordinary badge?") is still one argument, and so the answer for a
 * stacked layout is unchanged whatever is passed.
 */
export function barcodeWidthPt(layout: BadgeLayout, hasDtcm = false): number {
  return resolveBarcodeRow(layout, hasDtcm).barcodeW;
}

/**
 * A real entry barcode's shape, width over height: `{19 digits}-{serial}` is
 * 400 x 80 pixels at the renderer's settings (barcode.ts, scale 2, height 14).
 */
const ENTRY_BARCODE_ASPECT = 5;

/**
 * How wide the bars themselves print, in points: the image is fitted into its
 * box keeping its shape, so on a landscape badge the band's height limits it
 * and the bars are narrower than the box (about 71mm in the 80mm row of a
 * 4x3in badge). The settings card's width control starts from this, so every
 * step of it changes the print.
 */
export function printedBarcodeWidthPt(layout: BadgeLayout, hasDtcm = false): number {
  const row = resolveBarcodeRow(layout, hasDtcm);
  return Math.min(row.barcodeW, row.barcodeH * ENTRY_BARCODE_ASPECT);
}

/**
 * Below roughly 50mm the bars get too fine for a desk scanner to read
 * reliably.
 *
 * The reasoning, so the number is arguable rather than magic: the encoded
 * value is `{19 digits}-{serial}`, which is 200 Code 128 modules (a 400px
 * image at the renderer's scale of 2, measured). The usual guidance for a
 * reliable X-dimension is 0.25mm per module, and 200 x 0.25mm is 50mm.
 *
 * Until Nov 30, 2026 this was 170pt (about 60mm), worked out from 233
 * modules, and it was compared with the barcode's BOX. Both were off: the box
 * is wider than the bars on a landscape badge, so a short badge passed with
 * bars far under the line, while the line itself was higher than the rule it
 * quoted. It is now the bars that are measured (`printedBarcodeWidthPt`),
 * against that rule's own figure. An event printed and scanned 55mm barcodes
 * for two days in November 2026.
 *
 * Not every stored code is that shape (review of 380134f1): one minted before
 * March 23, 2026 (`QR-{13 digits}-{7 characters}`) is 299 modules, and a serial
 * of five digits or more adds a few. Those need more width than this line
 * allows for, as they did under the old one; ROADMAP has it.
 *
 * This is a WARNING, never a block. An organiser who prints a test badge and
 * finds it scans fine on their hardware knows more than this constant does.
 */
export const MIN_SCANNABLE_BARCODE_PT = 141.73; // 50mm

export function barcodeTooNarrow(layout: BadgeLayout, hasDtcm = false): boolean {
  // Either set printing a barcode is enough: an event with the barcode off for
  // everyone but on for exhibitors still prints bars that must scan.
  const printsBarcode = layout.fields.barcode || !!layout.exhibitorFields?.barcode;
  return printsBarcode && printedBarcodeWidthPt(layout, hasDtcm) < MIN_SCANNABLE_BARCODE_PT;
}

/**
 * Badge POLICY, as opposed to badge geometry.
 *
 * Deliberately its own type and its own reader rather than a field on
 * `BadgeLayout`: the layout object is handed to the PDF renderer, and the
 * renderer has no business knowing whether an attendee may reprint. They share
 * the `settings.badge` blob because that is where an organiser looks for
 * anything about badges, but they are read separately.
 */
export interface BadgePolicy {
  /**
   * May an attendee reprint their own badge at the self-service kiosk?
   *
   * Defaults to FALSE (owner, Aug 25 2026), so an attendee prints once and a
   * second copy is a deliberate, staffed action. This REVERSES the original
   * kiosk behaviour, which reprinted on an already-checked-in scan as
   * lost-badge self-service, soft-capped at 3 per hour. The cap was a guard
   * against a photographed barcode farming badges; off-by-default removes the
   * hole rather than bounding it, and the desk remains the escape hatch.
   *
   * The direction is the strict one for the same reason every other
   * credential-adjacent flag here is strict: an absent key, a corrupt blob or
   * a string "true" must all resolve to "no reprint". Handing out a second
   * physical credential because a JSON blob was malformed is not recoverable
   * by fixing the blob afterwards.
   */
  allowKioskReprint: boolean;
  /**
   * Full-page image behind the self-service kiosk (owner, Nov 4 2026: "full
   * page branding on left and right like the webinar console"). Null = the
   * plain white kiosk. Only an upload or an https URL, checked here on read
   * because the general settings save writes `settings.badge` unvalidated
   * (the same read-side check as the webinar page background).
   */
  kioskBackgroundUrl: string | null;
}

export const DEFAULT_BADGE_POLICY: BadgePolicy = { allowKioskReprint: false, kioskBackgroundUrl: null };

export function readBadgePolicy(settings: unknown): BadgePolicy {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return DEFAULT_BADGE_POLICY;
  }
  const raw = (settings as Record<string, unknown>).badge;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return DEFAULT_BADGE_POLICY;
  }
  const background = (raw as Record<string, unknown>).kioskBackgroundUrl;
  return {
    allowKioskReprint: (raw as Record<string, unknown>).allowKioskReprint === true,
    kioskBackgroundUrl:
      typeof background === "string" && isUploadOrHttpsUrl(background) ? background : null,
  };
}
