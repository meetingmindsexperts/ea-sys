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
  it("are exactly the two we store pictures on", () => {
    expect(hosts).toEqual(["airdrive.eventsair.com", "**.meetingmindsgroup.com"]);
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

  it("SVG stays refused", () => {
    expect(source).not.toContain("dangerouslyAllowSVG");
  });
});
