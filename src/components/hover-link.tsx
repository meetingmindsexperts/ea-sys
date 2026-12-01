"use client";

/**
 * A link whose page is fetched in advance only once someone points at it
 * (Nov 30, 2026).
 *
 * A plain `next/link` fetches its page as soon as the link is ON SCREEN, twice
 * (the route's outline, then its content). The sidebar shows 12 to 25 links
 * and the Events page a row per event, so one Dashboard load sent 35 of these
 * requests beside the 7 it needed, and one Events load 49. On production they
 * were about 40% of all requests and 29% of the server's working time, and the
 * page's own data queued behind them (the server works one job at a time).
 *
 * This is the framework's own pattern for that: no fetch until the pointer,
 * the keyboard focus or a finger is on the link, the default behaviour while
 * it is, and nothing again once it has left.
 * A click with the mouse is as fast as before; a tap on a touch screen waits
 * one round trip. Use it for a link that sits in a list or a menu of many;
 * a page's one main link can stay a plain `next/link`.
 */
import Link from "next/link";
import { useState, type ComponentProps } from "react";

type LinkProps = ComponentProps<typeof Link>;

/**
 * What the link is told about fetching in advance. A caller's own choice
 * always wins (an external file passes `false`); otherwise nothing until the
 * link is wanted, then the framework's default (`null`).
 */
export function prefetchSetting(explicit: LinkProps["prefetch"] | undefined, wanted: boolean): LinkProps["prefetch"] {
  if (explicit !== undefined) return explicit;
  return wanted ? null : false;
}

export function HoverLink({ prefetch, onMouseEnter, onMouseLeave, onFocus, onBlur, onTouchStart, ...rest }: LinkProps) {
  // Wanted only WHILE pointed at. A link left woken is a plain link again for
  // as long as it stays mounted, and the sidebar stays mounted across pages:
  // the framework asks again for every woken link it can see after each
  // navigation, so the saving would wear off through a session (review of
  // 21597a028). What was fetched while pointed at stays in the router's cache.
  const [wanted, setWanted] = useState(false);
  return (
    <Link
      {...rest}
      prefetch={prefetchSetting(prefetch, wanted)}
      onMouseEnter={(e) => {
        setWanted(true);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        setWanted(false);
        onMouseLeave?.(e);
      }}
      onFocus={(e) => {
        setWanted(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setWanted(false);
        onBlur?.(e);
      }}
      onTouchStart={(e) => {
        setWanted(true);
        onTouchStart?.(e);
      }}
    />
  );
}
