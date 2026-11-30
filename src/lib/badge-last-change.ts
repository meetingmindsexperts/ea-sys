/**
 * Who last CHANGED an event's badge settings (Nov 30, 2026).
 *
 * Every badge prints from what is saved at that moment, for everyone. At an
 * event in November 2026 the settings were saved 26 times by four people while
 * five people printed, so badges printed minutes apart came out different and
 * nobody printing could see that anything had changed. The Badge card now
 * says who changed them last, and when.
 *
 * Read from the event's own audit rows, so nothing about saving changes. A
 * Settings save sends the badge group every time, changed or not, so the
 * newest save is not the answer: the answer is the newest save whose badge
 * differs from the save before it. Each is compared AS THE PRINT READS IT
 * (`readBadgeLayout`, `readBadgePolicy`), so a save that only added a key the
 * reader defaults anyway (a new build's first save) is not a change.
 */
import { readBadgeLayout, readBadgePolicy } from "@/lib/badge-layout";

/** The badge group a save carried, as the print would read it; null when the save carried none. */
function badgeAsRead(changes: unknown): string | null {
  const settings = (changes as { settings?: unknown } | null)?.settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings) || !("badge" in settings)) return null;
  return JSON.stringify([readBadgeLayout({ settings }), readBadgePolicy(settings)]);
}

/**
 * The save that last changed the badge, from an event's saves NEWEST FIRST.
 * `historyComplete`: the rows reach back to the event's first save, so the
 * oldest one that carried a badge set it. When they do not and every save in
 * hand carries the same badge, the answer is not in hand: null.
 */
export function lastBadgeChange<T extends { changes: unknown }>(newestFirst: readonly T[], historyComplete: boolean): T | null {
  const saves = newestFirst
    .map((row) => ({ row, badge: badgeAsRead(row.changes) }))
    .filter((save) => save.badge !== null);
  const changed = saves.find((save, i) => i < saves.length - 1 && save.badge !== saves[i + 1].badge);
  if (changed) return changed.row;
  return historyComplete ? (saves.at(-1)?.row ?? null) : null;
}
