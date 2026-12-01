import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Which hosts the image optimiser (/_next/image) will fetch a picture from
 * (Dec 1, 2026). The route is public, so the list is an allow-list of the
 * hosts we actually store pictures on, each by its exact name. Until that day
 * it held `*.supabase.co` and `*.eventsair.com`: any project on a service
 * anyone can sign up to. Adding a host here is a decision; a wildcard over
 * somebody else's domain is never the answer.
 *
 * Read from the file, as next-config-security-headers.test.ts does: the
 * config is wrapped in withSentryConfig and read at build time.
 */
const source = readFileSync(path.join(process.cwd(), "next.config.ts"), "utf8");
const block = source.slice(source.indexOf("remotePatterns: ["), source.indexOf("],", source.indexOf("remotePatterns: [")));
// Not the comments: they name the hosts that were removed.
const code = block.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
const hosts = [...code.matchAll(/hostname:\s*"([^"]+)"/g)].map((m) => m[1]);

describe("next.config.ts: the image optimiser's hosts", () => {
  it("are exactly the two our pictures are on", () => {
    expect(hosts).toEqual(["airdrive.eventsair.com", "**.meetingmindsgroup.com"]);
  });

  it("the EventsAir host is only our own account's public folder, on the default port", () => {
    expect(code).toMatch(
      /hostname:\s*"airdrive\.eventsair\.com",\s*port:\s*"",\s*pathname:\s*"\/eventsairseasiaprod\/production-meetingminds-public\/\*\*"/,
    );
  });

  it("a wildcard covers only our own domain, and only its uploads", () => {
    const wild = hosts.filter((h) => h.includes("*"));
    expect(wild).toEqual(["**.meetingmindsgroup.com"]);
    expect(code).toMatch(/hostname:\s*"\*\*\.meetingmindsgroup\.com",\s*pathname:\s*"\/uploads\/\*\*"/);
  });

  it("every host is https", () => {
    expect(code.match(/protocol:\s*"https"/g)).toHaveLength(hosts.length);
    expect(code).not.toContain('"http"');
  });

  // The list is read as text, so an entry written another way would not be
  // seen above (review of 4ae479ad7). Each of these is a way to add a host:
  // refused here, so adding one means writing it the plain way and changing
  // the first test, which is the decision this file exists to force.
  it("the list is written one plain way, so nothing can be added unseen", () => {
    expect(code.match(/\{/g)).toHaveLength(hosts.length);
    for (const other of ["new URL(", "...", "'", "`", '"hostname"']) expect(code, other).not.toContain(other);
    const uncommented = source.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    expect(uncommented.match(/remotePatterns/g)).toHaveLength(1);
    expect(uncommented).not.toMatch(/\bdomains\s*:/);
    expect(uncommented).not.toContain("dangerouslyAllowLocalIP");
  });

  it("SVG stays refused and no redirect is followed", () => {
    expect(source).not.toContain("dangerouslyAllowSVG");
    expect(source).toMatch(/maximumRedirects:\s*0,/);
  });
});
