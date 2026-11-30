/**
 * Badge geometry (Aug 25, 2026).
 *
 * The load-bearing property is the FIRST describe block: at the default size
 * every scale factor is exactly 1 and the origin is exactly where it has
 * always been, so this ships without moving a single existing badge. Every
 * organiser who has calibrated a printer against `badgeVerticalOffset` keeps
 * their calibration.
 */
import { describe, it, expect } from "vitest";
import PDFDocument from "pdfkit";
import {
  exhibitorBadgeData,
  printedBadgeType,
  A4_W,
  BASE_BADGE_H,
  BASE_BADGE_W,
  BASE_TOP_MARGIN,
  DEFAULT_BADGE_LAYOUT,
  BASE_MARGIN,
  badgeScale,
  barcodeTooNarrow,
  MIN_SCANNABLE_BARCODE_PT,
  barcodeWidthPt,
  printedBarcodeWidthPt,
  mmToPt,
  ptToMm,
  readBadgeLayout,
  resolveBadgeOrigin,
  resolveBarcodeRow,
  badgeSerialTop,
  badgeNameTop,
  badgeNameBandH,
  badgeDetailTop,
  DEFAULT_BADGE_FONT_SIZES,
  readBadgePolicy,
  DEFAULT_BADGE_POLICY,
  type BadgeLayout,
} from "@/lib/badge-layout";

describe("defaults reproduce the old hardcoded badge exactly", () => {
  it("an event with no badge settings resolves to 4x3 centred", () => {
    expect(readBadgeLayout({})).toEqual(DEFAULT_BADGE_LAYOUT);
  });

  it("scales are EXACTLY 1, not approximately", () => {
    // Approximately-1 would shift every interior element by a fraction of a
    // point and silently invalidate existing print calibration.
    const s = badgeScale(DEFAULT_BADGE_LAYOUT);
    expect(s).toEqual({ sx: 1, sy: 1, sf: 1 });
  });

  it("the origin is the same expression the route used to hardcode", () => {
    expect(resolveBadgeOrigin(DEFAULT_BADGE_LAYOUT)).toEqual({
      x: (A4_W - BASE_BADGE_W) / 2,
      y: BASE_TOP_MARGIN,
    });
  });

  it("the legacy badgeVerticalOffset column still moves the badge", () => {
    // Nobody's calibration is lost just because the new blob is absent.
    const layout = readBadgeLayout({ badgeVerticalOffset: 25 });
    expect(layout.offsetYPt).toBe(25);
    expect(resolveBadgeOrigin(layout).y).toBe(BASE_TOP_MARGIN + 25);
  });

  it("but the blob wins once an organiser saves", () => {
    const layout = readBadgeLayout({
      badgeVerticalOffset: 25,
      settings: { badge: { offsetYPt: -10 } },
    });
    expect(layout.offsetYPt).toBe(-10);
  });
});

describe("alignment on the A4 sheet", () => {
  const at = (align: string, widthPt = BASE_BADGE_W) =>
    resolveBadgeOrigin({ ...DEFAULT_BADGE_LAYOUT, widthPt, align: align as never }).x;

  it("left is flush to the page edge", () => {
    expect(at("left")).toBe(0);
  });

  it("right puts the badge's right edge on the page's right edge", () => {
    expect(at("right")).toBe(A4_W - BASE_BADGE_W);
    expect(at("right") + BASE_BADGE_W).toBeCloseTo(A4_W, 10);
  });

  it("centre leaves equal margins", () => {
    expect(at("center")).toBeCloseTo((A4_W - BASE_BADGE_W) / 2, 10);
  });

  it("alignment is computed against the ACTUAL width, not the default", () => {
    // The bug this pins: aligning a 200pt badge using the 288pt constant
    // would leave it 44pt off centre and hanging past the right edge.
    expect(at("center", 200)).toBeCloseTo((A4_W - 200) / 2, 10);
    expect(at("right", 200)).toBeCloseTo(A4_W - 200, 10);
  });

  it("the nudge is applied after alignment", () => {
    const x = resolveBadgeOrigin({ ...DEFAULT_BADGE_LAYOUT, align: "left", offsetXPt: 20 }).x;
    expect(x).toBe(20);
  });
});

describe("interior scaling", () => {
  it("fills the badge on each axis independently", () => {
    const s = badgeScale({ ...DEFAULT_BADGE_LAYOUT, widthPt: 576, heightPt: 216 });
    expect(s.sx).toBe(2);
    expect(s.sy).toBe(1);
  });

  it("sizes type on the SMALLER axis so it cannot overflow", () => {
    // A wide, short badge: doubling type to match the width would push the
    // bottom row and the DTCM band straight off the card.
    const s = badgeScale({ ...DEFAULT_BADGE_LAYOUT, widthPt: 576, heightPt: 216 });
    expect(s.sf).toBe(1);

    const tall = badgeScale({ ...DEFAULT_BADGE_LAYOUT, widthPt: 288, heightPt: 432 });
    expect(tall.sf).toBe(1);
  });

  it("shrinks everything on a smaller badge", () => {
    const s = badgeScale({ ...DEFAULT_BADGE_LAYOUT, widthPt: 144, heightPt: 108 });
    expect(s).toEqual({ sx: 0.5, sy: 0.5, sf: 0.5 });
  });
});

describe("defensive reads", () => {
  it("falls back per FIELD, not wholesale", () => {
    // One bad number must not take the other four down. A badge at the wrong
    // size is recoverable; a badge that fails to render stops the desk.
    const layout = readBadgeLayout({
      settings: { badge: { widthPt: "wide", heightPt: 300, align: "right" } },
    });
    expect(layout.widthPt).toBe(BASE_BADGE_W);
    expect(layout.heightPt).toBe(300);
    expect(layout.align).toBe("right");
  });

  it("rejects an unknown alignment rather than passing it through", () => {
    expect(readBadgeLayout({ settings: { badge: { align: "justify" } } }).align).toBe(
      "center",
    );
  });

  it("survives settings that are not an object", () => {
    for (const settings of [null, undefined, "x", 42, [], { badge: [] }, { badge: 7 }]) {
      expect(readBadgeLayout({ settings })).toEqual(DEFAULT_BADGE_LAYOUT);
    }
  });

  it("clamps a size that would render off the sheet", () => {
    const layout = readBadgeLayout({
      settings: { badge: { widthPt: 99999, heightPt: 1 } },
    });
    expect(layout.widthPt).toBe(A4_W);
    expect(layout.heightPt).toBe(80);
  });

  it("clamps the nudge to the range the vertical offset always had", () => {
    const layout = readBadgeLayout({
      settings: { badge: { offsetXPt: 5000, offsetYPt: -5000 } },
    });
    expect(layout.offsetXPt).toBe(200);
    expect(layout.offsetYPt).toBe(-200);
  });

  it("ignores NaN and Infinity, which JSON.parse can produce via strings", () => {
    const layout = readBadgeLayout({
      settings: { badge: { widthPt: NaN, heightPt: Infinity } },
    });
    expect(layout.widthPt).toBe(BASE_BADGE_W);
    expect(layout.heightPt).toBe(BASE_BADGE_H);
  });
});

describe("unit conversion for the settings form", () => {
  it("round-trips millimetres", () => {
    expect(ptToMm(mmToPt(101.6))).toBeCloseTo(101.6, 6);
  });

  it("agrees with the known stock size the defaults came from", () => {
    // 4" x 3" is 101.6mm x 76.2mm. If this drifts, the form is lying about
    // what size the organiser is choosing.
    expect(ptToMm(BASE_BADGE_W)).toBeCloseTo(101.6, 1);
    expect(ptToMm(BASE_BADGE_H)).toBeCloseTo(76.2, 1);
  });
});

describe("the settings form round-trip preserves exactness", () => {
  // Found in the browser, not by a test: the form works in millimetres, so
  // 288pt renders as 101.6mm and converts back to 287.9999998185827. That is
  // visually identical and quietly fatal — badgeScale returns 0.99999999
  // instead of 1, every interior offset shifts by a fraction of a point, and
  // the promise that an untouched event prints what it always printed is gone.
  //
  // Every other test in this file builds a layout object directly and never
  // passes through the form, which is exactly why none of them caught it.

  it("the default badge survives a points -> mm -> points trip exactly", () => {
    expect(mmToPt(ptToMm(BASE_BADGE_W))).toBe(BASE_BADGE_W);
    expect(mmToPt(ptToMm(BASE_BADGE_H))).toBe(BASE_BADGE_H);
  });

  it("and the form's rounded display value still lands on exact points", () => {
    // The form shows one decimal place, so this is the number a real organiser
    // actually submits.
    const shown = (pt: number) => Math.round(ptToMm(pt) * 10) / 10;
    expect(mmToPt(shown(BASE_BADGE_W))).toBe(BASE_BADGE_W);
    expect(mmToPt(shown(BASE_BADGE_H))).toBe(BASE_BADGE_H);
  });

  it("so a layout saved from an untouched form still scales by exactly 1", () => {
    // The property the whole no-regression guarantee rests on.
    const layout = readBadgeLayout({
      settings: {
        badge: {
          widthPt: mmToPt(101.6),
          heightPt: mmToPt(76.2),
        },
      },
    });
    expect(badgeScale(layout)).toEqual({ sx: 1, sy: 1, sf: 1 });
  });
});

describe("barcode scannability warning", () => {
  // Desk staff scan the BADGE for attendance, so the barcode is the credential
  // and an unreadable one is a queue at the door. Shrinking the badge shrinks
  // the bars with it, and nothing used to say so.
  const at = (widthPt: number, barcode = true): BadgeLayout => ({
    ...DEFAULT_BADGE_LAYOUT,
    widthPt,
    fields: { ...DEFAULT_BADGE_LAYOUT.fields, barcode },
  });

  it("reads the same width the renderer actually draws", () => {
    // Derived from the renderer's own expression, not re-estimated. If these
    // drift, the warning starts lying in one direction or the other.
    const w = barcodeWidthPt(DEFAULT_BADGE_LAYOUT);
    expect(w).toBe(BASE_BADGE_W - BASE_MARGIN * 2 - 20);
    expect(ptToMm(w)).toBeCloseTo(80.4, 1);
  });

  it("does not warn on the default 4-inch badge", () => {
    expect(barcodeTooNarrow(DEFAULT_BADGE_LAYOUT)).toBe(false);
  });

  it("warns once the badge is too narrow to carry readable bars", () => {
    // 60mm of badge leaves 47.5mm of barcode; 64mm leaves just over the 50mm line.
    expect(barcodeTooNarrow(at(170))).toBe(true);
    expect(barcodeTooNarrow(at(182))).toBe(false);
  });

  // Nov 30, 2026: the warning used to compare the barcode's BOX with 60mm. The
  // bars are what a scanner reads, and on a landscape badge the band's height
  // limits them, so a short badge passed with bars far under the line.
  it("measures the bars as they print: a short badge warns although its row is wide", () => {
    const short: BadgeLayout = { ...DEFAULT_BADGE_LAYOUT, widthPt: mmToPt(100), heightPt: mmToPt(50) };
    expect(ptToMm(barcodeWidthPt(short))).toBeGreaterThan(75);
    expect(ptToMm(printedBarcodeWidthPt(short))).toBeLessThan(50);
    expect(barcodeTooNarrow(short)).toBe(true);
  });

  it("the line is 50mm: 0.25mm for each of a real barcode's 200 modules", () => {
    expect(ptToMm(MIN_SCANNABLE_BARCODE_PT)).toBeCloseTo(50, 1);
    // The 110 x 72mm badge an event printed and scanned at 55mm in November 2026.
    const hub: BadgeLayout = { ...DEFAULT_BADGE_LAYOUT, widthPt: 311.81, heightPt: 204.09 };
    expect(barcodeTooNarrow({ ...hub, barcodeMaxWidthPt: mmToPt(55) })).toBe(false);
    expect(barcodeTooNarrow({ ...hub, barcodeMaxWidthPt: mmToPt(49) })).toBe(true);
  });

  it("never warns when the barcode is switched off", () => {
    // An overprinted badge with no barcode has nothing to be unreadable.
    expect(barcodeTooNarrow(at(120, false))).toBe(false);
  });

  it("the threshold sits below the smallest common stock, not above it", () => {
    // 3.5" x 2.25" is a real badge size an organiser can pick from the
    // presets. If the warning fired on a preset it would be noise. Judged at
    // its real height too, where the bars print about 53mm.
    expect(barcodeTooNarrow(at(mmToPt(88.9)))).toBe(false);
    const preset: BadgeLayout = { ...DEFAULT_BADGE_LAYOUT, widthPt: mmToPt(88.9), heightPt: mmToPt(57.2) };
    expect(ptToMm(printedBarcodeWidthPt(preset))).toBeCloseTo(53, 0);
    expect(barcodeTooNarrow(preset)).toBe(false);
  });
});

describe("barcode / DTCM QR arrangement", () => {
  const sideBySide: BadgeLayout = {
    ...DEFAULT_BADGE_LAYOUT,
    barcodeArrangement: "side-by-side",
  };

  it("defaults to the historical stacked layout", () => {
    // Anything else would silently re-print every existing event's badge the
    // moment this shipped.
    expect(DEFAULT_BADGE_LAYOUT.barcodeArrangement).toBe("stacked");
    expect(readBadgeLayout({}).barcodeArrangement).toBe("stacked");
  });

  it("a corrupt or unknown value falls back to stacked, not to nothing", () => {
    // Same direction as every other reader here: a badge that prints as it
    // always did is recoverable; one that rearranges itself is a reprint.
    for (const bad of ["sidebyside", "", 1, null, {}, ["side-by-side"]]) {
      expect(
        readBadgeLayout({ settings: { badge: { barcodeArrangement: bad } } })
          .barcodeArrangement,
      ).toBe("stacked");
    }
  });

  it("round-trips a valid arrangement off the settings blob", () => {
    expect(
      readBadgeLayout({ settings: { badge: { barcodeArrangement: "side-by-side" } } })
        .barcodeArrangement,
    ).toBe("side-by-side");
  });

  it("stacked draws the QR in its own band BELOW the barcode", () => {
    const row = resolveBarcodeRow(DEFAULT_BADGE_LAYOUT, true);
    expect(row.qrDy).toBeGreaterThan(row.barcodeDy + row.barcodeH);
    // Full content width — the QR is not in the barcode's way.
    expect(row.barcodeW).toBe(BASE_BADGE_W - BASE_MARGIN * 2 - 20);
  });

  it("side-by-side puts them on ONE row and narrows the barcode", () => {
    const row = resolveBarcodeRow(sideBySide, true);
    const stacked = resolveBarcodeRow(DEFAULT_BADGE_LAYOUT, true);

    // Vertically overlapping, i.e. actually beside each other.
    expect(row.qrDy).toBeGreaterThanOrEqual(row.barcodeDy);
    expect(row.qrDy).toBeLessThan(row.barcodeDy + row.barcodeH);
    // And the barcode gave up exactly the QR plus the gap.
    expect(row.barcodeW).toBeLessThan(stacked.barcodeW);
    expect(stacked.barcodeW - row.barcodeW).toBe(row.qrSize + 8);
    // Never overlapping horizontally.
    expect(row.barcodeDx + row.barcodeW).toBeLessThanOrEqual(row.qrDx);
  });

  it("side-by-side changes NOTHING when no QR will be drawn", () => {
    // A flagged event still prints full-width bars for a registration whose
    // code was never imported, or whose QR failed to rasterise. Narrowing the
    // barcode to reserve empty space would cost scannability for nothing.
    expect(resolveBarcodeRow(sideBySide, false)).toEqual(
      resolveBarcodeRow(DEFAULT_BADGE_LAYOUT, false),
    );
  });

  it("stacked CENTRES the QR; side-by-side flushes it right", () => {
    // Owner, Aug 25 2026, superseding this file's original assertion that the
    // QR sits flush right in BOTH arrangements. That was defended on the
    // grounds that it should not appear to jump when the setting is flipped,
    // which does not survive contact with the two layouts: stacked is a column
    // of centred symbols, so a QR hanging off one edge reads as misaligned.
    const stacked = resolveBarcodeRow(DEFAULT_BADGE_LAYOUT, true);
    const centre = (BASE_BADGE_W - stacked.qrSize) / 2;
    expect(stacked.qrDx).toBeCloseTo(centre, 5);

    const beside = resolveBarcodeRow(sideBySide, true);
    expect(beside.qrDx).toBe(BASE_BADGE_W - BASE_MARGIN - beside.qrSize);
    expect(beside.qrDx).toBeGreaterThan(stacked.qrDx);
  });

  it("the stacked barcode and QR share the same centre line", () => {
    // The point of the change: the column reads as a column.
    const row = resolveBarcodeRow(DEFAULT_BADGE_LAYOUT, true);
    expect(row.barcodeDx + row.barcodeW / 2).toBeCloseTo(row.qrDx + row.qrSize / 2, 5);
  });

  it("costs the barcode the QR plus the gap, NOT half the width", () => {
    // Worth stating as a number, because "side by side halves the barcode" is
    // the intuitive guess and it is wrong: the QR is 40pt square, so a default
    // 4in badge's barcode row goes from ~80mm to ~64mm, which is still above
    // the ~50mm a desk scanner wants. The cost is real but small.
    expect(ptToMm(barcodeWidthPt(DEFAULT_BADGE_LAYOUT, true))).toBeCloseTo(80.4, 1);
    expect(ptToMm(barcodeWidthPt(sideBySide, true))).toBeCloseTo(63.5, 1);
  });

  it("the width warning follows the arrangement", () => {
    // The default 4in badge survives side-by-side with ~13mm to spare. The
    // arrangement matters at sizes where stacked is still fine and side by
    // side is not — that band is exactly what the warning exists to catch.
    const narrow = (l: BadgeLayout): BadgeLayout => ({ ...l, widthPt: mmToPt(75) });

    expect(barcodeTooNarrow(DEFAULT_BADGE_LAYOUT, true)).toBe(false);
    expect(barcodeTooNarrow(sideBySide, true)).toBe(false);

    expect(barcodeTooNarrow(narrow(DEFAULT_BADGE_LAYOUT), true)).toBe(false);
    expect(barcodeTooNarrow(narrow(sideBySide), true)).toBe(true);
  });

  it("the warning does NOT fire on an event that prints no QR", () => {
    // A warning that fires when it should not is one an organiser learns to
    // scroll past.
    expect(barcodeTooNarrow(sideBySide, false)).toBe(false);
  });

  it("a badge too narrow to hold both clamps the barcode at zero", () => {
    const tiny: BadgeLayout = { ...sideBySide, widthPt: 80 };
    expect(resolveBarcodeRow(tiny, true).barcodeW).toBeGreaterThanOrEqual(0);
  });
});

describe("the vertical bands cannot overlap", () => {
  /**
   * THE REGRESSION. Between Aug 25 and Aug 26 2026 the registration number sat
   * at +58, directly under the name — and the name is allowed to WRAP, so a
   * long name drew its second line straight through the number. The preview's
   * deliberately long sample name showed it on the first look.
   *
   * The test that existed then asserted the number landed "between the name
   * and the org band", reasoning that the name occupies 30..52 at 18pt. That
   * reasoning is the bug: it is only true for a name that fits one line, and
   * a badge renderer does not get to assume that.
   *
   * So these pin the STRUCTURE — each band ends where the next begins — rather
   * than any one element's coordinate.
   */
  it("puts the registration number above the name, not inside its band", () => {
    expect(badgeSerialTop(1)).toBeLessThan(badgeNameTop(1));
  });

  it("leaves the number's own line room before the name starts", () => {
    // A 10pt Helvetica line boxes at roughly 11.6pt.
    expect(badgeNameTop(1) - badgeSerialTop(1)).toBeGreaterThanOrEqual(12);
  });

  it("gives the name EXACTLY the space above the line below it", () => {
    // Derived, not a literal. The old code handed the name a fixed 48pt of
    // height inside a 42pt gap, which is how a wrapped line escaped its band.
    expect(badgeNameTop(1) + badgeNameBandH(1)).toBe(badgeDetailTop(1));
  });

  it("fits two lines of the name once the size is turned down", () => {
    /**
     * MEASURED with pdfkit, not multiplied by a guessed leading. The first
     * version of this test used 1.16 and passed; the real figure for
     * Helvetica-Bold is 1.19, so at the default 18pt two lines need 42.84
     * against a 42pt band and the name TRUNCATES. The test cleared the bar
     * while asserting the opposite of what the renderer does.
     *
     * Both halves are here on purpose. The second is the reason the type size
     * is an organiser control rather than something auto-fitted: the trade
     * between one big truncated line and two smaller complete ones belongs to
     * the person holding the printed stock, and 16pt is where it flips on a
     * standard 4x3in badge.
     */
    const doc = new PDFDocument({ size: "A4", margin: 0 });

    doc.font("Helvetica-Bold").fontSize(16);
    expect(doc.currentLineHeight(true) * 2).toBeLessThanOrEqual(badgeNameBandH(1));

    doc.fontSize(DEFAULT_BADGE_FONT_SIZES.name);
    expect(doc.currentLineHeight(true) * 2).toBeGreaterThan(badgeNameBandH(1));
  });

  it("scales every band with the badge", () => {
    expect(badgeSerialTop(2)).toBe(badgeSerialTop(1) * 2);
    expect(badgeNameTop(2)).toBe(badgeNameTop(1) * 2);
    expect(badgeNameBandH(2)).toBe(badgeNameBandH(1) * 2);
    expect(badgeDetailTop(2)).toBe(badgeDetailTop(1) * 2);
  });
});

describe("organiser-controlled type sizes", () => {
  it("defaults to the sizes the badge has always printed", () => {
    // Organisation and country are 10, the size COUNTRY has always printed
    // at, so every event that never touched these settings prints exactly
    // what it printed before.
    expect(readBadgeLayout({}).fontSizes).toEqual({ name: 18, organization: 10, country: 10, badgeType: 20 });
  });

  it("honours a saved size", () => {
    const l = readBadgeLayout({ settings: { badge: { fontSizes: { name: 24 } } } });
    expect(l.fontSizes.name).toBe(24);
  });

  it("falls back PER FIELD, so one bad number cannot resize the rest", () => {
    const l = readBadgeLayout({
      settings: { badge: { fontSizes: { name: "big", detail: 14 } } },
    });
    expect(l.fontSizes.name).toBe(DEFAULT_BADGE_FONT_SIZES.name);
    // `detail` is the one size the two shared until Nov 27, 2026: an event
    // saved then reads it for both, so it prints what it printed.
    expect(l.fontSizes).toMatchObject({ organization: 14, country: 14 });
    // Its own size wins over the shared one.
    const own = readBadgeLayout({ settings: { badge: { fontSizes: { detail: 14, country: 8 } } } }).fontSizes;
    expect(own).toMatchObject({ organization: 14, country: 8 });
    expect(l.fontSizes.badgeType).toBe(DEFAULT_BADGE_FONT_SIZES.badgeType);
  });

  it("clamps rather than rejecting, so a typo cannot blank the badge", () => {
    expect(readBadgeLayout({ settings: { badge: { fontSizes: { name: 0 } } } }).fontSizes.name)
      .toBe(6);
    expect(readBadgeLayout({ settings: { badge: { fontSizes: { name: 900 } } } }).fontSizes.name)
      .toBe(48);
  });
});

describe("badge policy — kiosk reprint", () => {
  it("is OFF unless explicitly and correctly set to boolean true", () => {
    // Strict for the same reason every credential-adjacent flag here is
    // strict: handing out a second physical badge because a JSON blob was
    // malformed is not recoverable by fixing the blob afterwards.
    expect(readBadgePolicy(undefined).allowKioskReprint).toBe(false);
    expect(readBadgePolicy(null).allowKioskReprint).toBe(false);
    expect(readBadgePolicy({}).allowKioskReprint).toBe(false);
    expect(readBadgePolicy({ badge: {} }).allowKioskReprint).toBe(false);
    expect(readBadgePolicy({ badge: null }).allowKioskReprint).toBe(false);
    expect(readBadgePolicy([]).allowKioskReprint).toBe(false);
    for (const truthy of ["true", 1, "yes", {}]) {
      expect(readBadgePolicy({ badge: { allowKioskReprint: truthy } }).allowKioskReprint).toBe(false);
    }
  });

  it("reads a real opt-in", () => {
    expect(readBadgePolicy({ badge: { allowKioskReprint: true } }).allowKioskReprint).toBe(true);
  });

  it("is read separately from the geometry", () => {
    // Deliberately not a field on BadgeLayout: that object goes to the PDF
    // renderer, which has no business knowing about reprints.
    expect("allowKioskReprint" in DEFAULT_BADGE_LAYOUT).toBe(false);
    expect(DEFAULT_BADGE_POLICY).toEqual({ allowKioskReprint: false, kioskBackgroundUrl: null });
  });
});

describe("badge policy: kiosk background (Nov 4, 2026)", () => {
  it("reads an upload or an https URL", () => {
    expect(readBadgePolicy({ badge: { kioskBackgroundUrl: "/uploads/media/2026/11/bg.jpg" } }).kioskBackgroundUrl)
      .toBe("/uploads/media/2026/11/bg.jpg");
    expect(readBadgePolicy({ badge: { kioskBackgroundUrl: "https://cdn.example.com/bg.jpg" } }).kioskBackgroundUrl)
      .toBe("https://cdn.example.com/bg.jpg");
  });

  it("is null when unset, cleared, or anything else", () => {
    // The general settings save writes settings.badge unvalidated, so the
    // read is the check: nothing but an upload or https reaches a CSS url().
    expect(readBadgePolicy(undefined).kioskBackgroundUrl).toBeNull();
    expect(readBadgePolicy({ badge: {} }).kioskBackgroundUrl).toBeNull();
    for (const bad of ["", null, 7, "http://example.com/bg.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA"]) {
      expect(readBadgePolicy({ badge: { kioskBackgroundUrl: bad } }).kioskBackgroundUrl).toBeNull();
    }
  });
});

describe("exhibitor badge fields (Oct 20, 2026)", () => {
  it("is off unless saved as an object, so no existing event changes", async () => {
    const { readBadgeLayout } = await import("@/lib/badge-layout");
    expect(readBadgeLayout({ settings: {} }).exhibitorFields).toBeNull();
    expect(readBadgeLayout({ settings: { badge: { exhibitorFields: true } } }).exhibitorFields).toBeNull();
    expect(readBadgeLayout({ settings: { badge: { exhibitorFields: null } } }).exhibitorFields).toBeNull();
  });

  it("a missing key takes the event's own value, and the border is always the event's", async () => {
    const { readBadgeLayout } = await import("@/lib/badge-layout");
    const layout = readBadgeLayout({
      settings: {
        badge: {
          fields: { border: false, organization: false, barcode: true },
          exhibitorFields: { barcode: false, organization: true, border: true },
        },
      },
    });
    expect(layout.exhibitorFields).toMatchObject({ barcode: false, organization: true, border: false, name: true });
  });

  it("the narrow-badge warning fires when only exhibitors print a barcode", async () => {
    const { readBadgeLayout, barcodeTooNarrow } = await import("@/lib/badge-layout");
    const narrow = { widthPt: 200, heightPt: 150 };
    const exhibitorOnly = readBadgeLayout({
      settings: { badge: { ...narrow, fields: { barcode: false }, exhibitorFields: { barcode: true } } },
    });
    expect(barcodeTooNarrow(exhibitorOnly)).toBe(true);
    const neither = readBadgeLayout({
      settings: { badge: { ...narrow, fields: { barcode: false }, exhibitorFields: { barcode: false } } },
    });
    expect(barcodeTooNarrow(neither)).toBe(false);
  });

  it("isExhibitorBadge ignores case and spaces, and nothing else matches", async () => {
    const { isExhibitorBadge } = await import("@/lib/badge-layout");
    expect(isExhibitorBadge(" exhibitor ")).toBe(true);
    expect(isExhibitorBadge("Exhibitors")).toBe(false);
    expect(isExhibitorBadge(null)).toBe(false);
  });
});

describe("the Exhibitor registration type sets the badge type (Oct 26, 2026)", () => {
  it("a type named Exhibitor, any case or spacing, gives badgeType Exhibitor", () => {
    expect(exhibitorBadgeData("Exhibitor")).toEqual({ badgeType: "Exhibitor" });
    expect(exhibitorBadgeData("  EXHIBITOR ")).toEqual({ badgeType: "Exhibitor" });
  });

  it("any other type, or none, writes nothing, so the stored badge type stays", () => {
    for (const name of ["Physician", "Exhibitors", "Exhibitor Staff", "", null, undefined]) {
      expect(exhibitorBadgeData(name)).toEqual({});
    }
  });
});

describe("what a badge prints when the badge type is blank (review M1, Oct 26, 2026)", () => {
  it("blank on the Exhibitor type prints Exhibitor (rows from before the type set it)", () => {
    expect(printedBadgeType(null, "Exhibitor")).toBe("Exhibitor");
    expect(printedBadgeType("  ", " exhibitor")).toBe("Exhibitor");
  });

  it("a badge type that is set always wins, even a hand-set one on the Exhibitor type", () => {
    expect(printedBadgeType("Committee", "Exhibitor")).toBe("Committee");
    expect(printedBadgeType("Exhibitor", "Allied Health")).toBe("Exhibitor");
  });

  it("blank on any other type stays blank (prints DELEGATE)", () => {
    expect(printedBadgeType(null, "Physician")).toBeNull();
    expect(printedBadgeType("", null)).toBeNull();
  });
});

describe("the organiser's barcode width (Nov 27, 2026)", () => {
  const capped = (pt: number | null, over: Partial<BadgeLayout> = {}): BadgeLayout => ({ ...DEFAULT_BADGE_LAYOUT, ...over, barcodeMaxWidthPt: pt });
  const full = resolveBarcodeRow(DEFAULT_BADGE_LAYOUT, false);

  it("is off by default, and an event that never set it prints the barcode it always printed", () => {
    expect(DEFAULT_BADGE_LAYOUT.barcodeMaxWidthPt).toBeNull();
    expect(readBadgeLayout({}).barcodeMaxWidthPt).toBeNull();
    expect(full).toEqual({ barcodeDx: 30, barcodeDy: 95, barcodeW: 228, barcodeH: 40, qrDx: 124, qrDy: 172, qrSize: 40 });
  });

  // Review of 85ad14ed: the box used to shrink in both directions, which left
  // the fitted image limited by its height and the bars about 12% narrower
  // than the number typed. Only the width narrows now.
  it("a smaller width narrows the box only, centred across, and asks for the image to be centred in the band", () => {
    const row = resolveBarcodeRow(capped(114), false);
    expect(row).toMatchObject({ barcodeW: 114, barcodeH: full.barcodeH, barcodeDy: full.barcodeDy, barcodeVCentred: true });
    expect(row.barcodeDx + row.barcodeW / 2).toBe(full.barcodeDx + full.barcodeW / 2);
    expect(barcodeWidthPt(capped(114))).toBe(114);
    expect(full.barcodeVCentred).toBeUndefined();
  });

  it("the bars print at the width typed once it is under what prints today, and a wider one changes nothing", () => {
    // 228 x 40 box, a 5:1 barcode: the band's height limits it to 200pt today.
    expect(printedBarcodeWidthPt(DEFAULT_BADGE_LAYOUT)).toBe(200);
    expect(printedBarcodeWidthPt(capped(212))).toBe(200);
    expect(printedBarcodeWidthPt(capped(170))).toBe(170);
    expect(printedBarcodeWidthPt(capped(114))).toBe(114);
  });

  it("a width wider than the row changes nothing: it can only make the barcode smaller", () => {
    expect(resolveBarcodeRow(capped(228), false)).toEqual(full);
    expect(resolveBarcodeRow(capped(500), false)).toEqual(full);
  });

  it("beside the compliance QR it shrinks the barcode in its own slot and leaves the QR where it was", () => {
    const beside = resolveBarcodeRow(capped(null, { barcodeArrangement: "side-by-side" }), true);
    const row = resolveBarcodeRow(capped(90, { barcodeArrangement: "side-by-side" }), true);
    expect(row.barcodeW).toBe(90);
    expect(row.barcodeDx + row.barcodeW / 2).toBeCloseTo(beside.barcodeDx + beside.barcodeW / 2);
    expect({ qrDx: row.qrDx, qrDy: row.qrDy, qrSize: row.qrSize }).toEqual({ qrDx: beside.qrDx, qrDy: beside.qrDy, qrSize: beside.qrSize });
  });

  it("a stored value that is not a number means no width set; a tiny or huge one is clamped", () => {
    for (const bad of ["100", true, {}, null, undefined, NaN, 0, -5]) {
      expect(readBadgeLayout({ settings: { badge: { barcodeMaxWidthPt: bad } } }).barcodeMaxWidthPt).toBeNull();
    }
    expect(readBadgeLayout({ settings: { badge: { barcodeMaxWidthPt: 1 } } }).barcodeMaxWidthPt).toBe(56.69);
    expect(readBadgeLayout({ settings: { badge: { barcodeMaxWidthPt: 142 } } }).barcodeMaxWidthPt).toBe(142);
  });

  it("the scan warning sees the organiser's width", () => {
    expect(barcodeTooNarrow(DEFAULT_BADGE_LAYOUT)).toBe(false);
    expect(barcodeTooNarrow(capped(114))).toBe(true);
  });
});
