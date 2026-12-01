/**
 * Links in a menu or a list are fetched in advance only once pointed at
 * (Nov 30, 2026).
 *
 * A plain `next/link` fetches its page as soon as it is on screen. Measured:
 * one Dashboard load sent 35 such requests beside the 7 it needed, an Events
 * load 49, and on production they were about 40% of all requests. Nothing on
 * the page looks different when one of these files goes back to `next/link`,
 * so the files are named here.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/link", () => ({ default: () => null }));

import { prefetchSetting } from "@/components/hover-link";

describe("prefetchSetting", () => {
  it("fetches nothing until the link is wanted, then leaves it to the framework's default", () => {
    expect(prefetchSetting(undefined, false)).toBe(false);
    expect(prefetchSetting(undefined, true)).toBeNull();
  });

  it("keeps a caller's own choice, wanted or not", () => {
    // The sidebar's external item is a static file: never fetched in advance.
    expect(prefetchSetting(false, true)).toBe(false);
    expect(prefetchSetting(true, false)).toBe(true);
    expect(prefetchSetting(null, false)).toBeNull();
  });
});

/** Every signed-in page draws the first three; the rest are pages of links to an event or its modules. */
const HOVER_ONLY_FILES = [
  "src/components/layout/sidebar.tsx",
  "src/components/layout/header.tsx",
  "src/components/layout/event-switcher.tsx",
  "src/components/agent/agent-launcher.tsx",
  "src/app/(dashboard)/events/[eventId]/page.tsx",
  "src/app/(dashboard)/events/[eventId]/event-actions.tsx",
  "src/app/(dashboard)/events/page.tsx",
  "src/app/(dashboard)/events/event-list-client.tsx",
  "src/app/(dashboard)/dashboard/page.tsx",
];

describe("the shell and the event lists", () => {
  it.each(HOVER_ONLY_FILES)("%s uses HoverLink, never next/link", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(source).not.toMatch(/from ["']next\/link["']/);
    expect(source).not.toMatch(/<Link\b/);
    expect(source).toMatch(/<HoverLink\b/);
  });

  it("the wrapper wakes on pointer, focus and touch, sleeps again on leave and blur, and hands on the caller's own handlers", () => {
    const source = readFileSync(join(process.cwd(), "src/components/hover-link.tsx"), "utf8");
    const sets = (handler: string, value: boolean) =>
      new RegExp(`${handler}=\\{\\((\\w+)\\) => \\{\\s*setWanted\\(${value}\\);\\s*${handler}\\?\\.\\(\\1\\);`);
    for (const handler of ["onMouseEnter", "onFocus", "onTouchStart"]) expect(source, handler).toMatch(sets(handler, true));
    // Left woken, a link is a plain link again and is asked for after every navigation.
    for (const handler of ["onMouseLeave", "onBlur"]) expect(source, handler).toMatch(sets(handler, false));
    // The one line that makes any of it take effect.
    expect(source).toMatch(/prefetch=\{prefetchSetting\(prefetch, wanted\)\}/);
  });
});
