/** buildAbstractDecisionVars: one builder behind the automatic status email and the bulk resend. */
import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ apiLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }));
vi.mock("@/lib/notifications", () => ({ notifyEventAdmins: vi.fn() }));
vi.mock("@/lib/travel-grant/server", () => ({ resolveTravelGrantBlock: vi.fn() }));
import { buildAbstractDecisionVars } from "@/lib/abstract-notifications";

describe("buildAbstractDecisionVars", () => {
  it("heading and message follow the status; notes are wrapped in our block with the text escaped", () => {
    const v = buildAbstractDecisionVars({ status: "REVISION_REQUESTED", reviewNotes: "Fix <i>fig 2</i>", reviewScore: 61 });
    expect(v).toMatchObject({ newStatus: "REVISION REQUESTED", statusHeading: "Revision Requested" });
    expect(String(v.reviewNotes)).toContain("Reviewer Notes");
    expect(String(v.reviewNotes)).toContain("Fix &lt;i&gt;fig 2&lt;/i&gt;");
  });
  // Owner, Nov 20, 2026: "Rejected" in an author's inbox sounded harsher than the decision is.
  it("a rejected abstract reads NOT ACCEPTED in the email, under a heading and a message that never say rejected", () => {
    const v = buildAbstractDecisionVars({ status: "REJECTED", reviewNotes: null, reviewScore: null });
    expect(v.newStatus).toBe("NOT ACCEPTED");
    expect(`${v.newStatus} ${v.statusHeading} ${v.statusMessage}`).not.toMatch(/reject/i);
    expect(buildAbstractDecisionVars({ status: "UNDER_REVIEW", reviewNotes: null, reviewScore: null }).newStatus).toBe("UNDER REVIEW");
  });
  // Owner, Dec 1, 2026 (abstract-author-view.ts): an author is told the status, not the reviewing behind it.
  it("an author is never sent a score, and is sent the reviewers' notes only while a revision is requested", () => {
    for (const status of ["SUBMITTED", "UNDER_REVIEW", "ACCEPTED", "REJECTED", "WITHDRAWN"]) {
      const v = buildAbstractDecisionVars({ status, reviewNotes: "Not novel", reviewScore: 61 });
      expect(v.reviewNotes, status).toBe("");
      expect(v.reviewScore, status).toBe("");
    }
    const revision = buildAbstractDecisionVars({ status: "REVISION_REQUESTED", reviewNotes: "Fix figure 2", reviewScore: 61 });
    expect(String(revision.reviewNotes)).toContain("Fix figure 2");
    expect(revision.reviewScore).toBe("");
  });
  it("no notes renders an empty block and no score renders empty (never undefined, which the renderer treats as an unknown token and refuses); feedback-only overrides the heading", () => {
    expect(buildAbstractDecisionVars({ status: "ACCEPTED", reviewNotes: null, reviewScore: null })).toMatchObject({ reviewNotes: "", reviewScore: "", statusHeading: "Abstract Accepted!" });
    expect(buildAbstractDecisionVars({ status: "ACCEPTED", reviewNotes: null, reviewScore: null, feedbackOnly: true }).statusHeading).toBe("Reviewer Feedback Received");
  });
});
