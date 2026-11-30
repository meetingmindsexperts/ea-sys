/**
 * Has someone else changed what this screen is about to save?
 *
 * The event Settings page loads the event once and each Save sends whole
 * groups of values as that screen holds them (the badge card is one blob).
 * Two people with the page open can therefore undo each other: reproduced on
 * two screens on Nov 30, 2026, where a save that changed one text size put
 * back the size a colleague had just changed. Nothing fails and nothing is
 * logged. (Found while looking into a report from an event where several
 * people changed and printed badges at once; the record of that event shows
 * no such overwrite, so this closes a hazard, not that report's cause.)
 *
 * The check compares what the SERVER held when this screen loaded with what it
 * holds now, only for the keys a save writes: the columns the body names, and
 * under `settings` the keys the body's own `settings` names. Server against
 * server, never against the form, so a value the form shows in another shape
 * (a local time, millimetres) can never read as a change.
 */
type Json = Record<string, unknown>;

function ownedSlice(data: Json | null | undefined, body: Json): string {
  const pick = (from: unknown, keys: string[]) =>
    [...keys].sort().map((key) => [key, (from as Json | null | undefined)?.[key] ?? null]);
  const { settings, ...columns } = body;
  return JSON.stringify([
    pick(data, Object.keys(columns)),
    pick(data?.settings, Object.keys((settings as Json | null | undefined) ?? {})),
  ]);
}

/** True when a key `body` writes holds a different value on the server now than when the screen loaded. */
export function changedElsewhere(loaded: Json, fresh: Json, body: Json): boolean {
  return ownedSlice(loaded, body) !== ownedSlice(fresh, body);
}
