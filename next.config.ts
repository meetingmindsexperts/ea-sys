import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

const nextConfig: NextConfig = {
  output: "standalone",

  // Compression belongs to nginx, not to the Node process (24 Sep 2026).
  // Next gzips every response by default, on the same event loop that serves
  // requests, and nginx does not re-compress a response that arrives already
  // encoded, so in production Node was doing all of it. nginx is built for
  // this and runs on its own workers.
  //
  // ⚠ nginx must keep its gzip block (deploy/nginx.conf, server context, live
  // on the box since 24 Sep 2026 and installed by setup.sh and the DR
  // bootstrap). Removing it with this line in place serves JS, CSS and page
  // data uncompressed (the login page would go from ~460 KB to ~1.7 MB). See
  // deploy/NGINX.md. Only the bare standalone with no nginx in front (local
  // runs) serves uncompressed, which is fine on a LAN.
  compress: false,

  // Do not advertise the framework in every response. nginx's server_tokens
  // off hides nginx's own version, but the X-Powered-By: Next.js header the
  // app emitted was untouched by it (verified with an unfiltered curl -D - on
  // production, Sep 18, 2026). Removing it costs nothing and is the first
  // line a header scanner prints.
  poweredByHeader: false,

  // The gate's own build skips Next's TypeScript pass, and ONLY the gate's
  // (scripts/gate.sh, Nov 24, 2026). The gate has just run the same check
  // itself on the same files: `next typegen` writes the route types this pass
  // would check, then `npm run type-check` reads them with the rest of the
  // repo. Running it a second time inside the build cost about 44 s of a
  // four-minute gate. CI's build and the production image never set this, so
  // they type check as before. **Never set it anywhere else**: a test lists the
  // only tracked files that may name it (gate-parity.test.ts).
  typescript: { ignoreBuildErrors: process.env.GATE_TYPES_ALREADY_CHECKED === "1" },

  // NOTE (Next ≥16.2): the Turbopack file tracer mirrors the whole repo into
  // .next/standalone (triggered by the log-archive module's env-overridable fs
  // root) and emits an "unexpected file in NFT list" build warning. Both
  // documented suppressions — the turbopackIgnore comment and
  // outputFileTracingExcludes — are no-ops under Turbopack (nextjs#95125).
  // The guard lives in the Dockerfile instead: the runner copies the
  // standalone output by ALLOWLIST, so the over-trace never reaches the image.
  // The warning itself is cosmetic; drop this note when upstream fixes it.

  // Security headers
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // SAMEORIGIN (was DENY before 2026-06-01) — DENY blocked our own
          // dashboard from iframing same-origin pages (e.g. the certificates
          // preview PDF), and the failure mode is browser-level + silent
          // (no server logs because the response never renders in the
          // frame). SAMEORIGIN still blocks external sites embedding our
          // pages for clickjacking — the only thing we used to also block
          // (which we now allow) is OUR OWN pages framing OUR OWN pages.
          // Matches the nginx-layer header at deploy/nginx.conf:26.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Modern equivalent — Content-Security-Policy frame-ancestors
          // supersedes X-Frame-Options on browsers that support both. 'self'
          // = only same-origin documents can frame us. Defense-in-depth
          // since some niche browsers ignore X-Frame-Options.
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), interest-cohort=()" },
        ],
      },
      {
        // The fonts an email may use (src/lib/email-fonts.ts). A mail app, and
        // our own sandboxed preview frames, fetch them from ANOTHER origin, and
        // a browser refuses a cross-origin font without this header. The files
        // are public and never change under a name, so they cache for a year.
        source: "/email-fonts/:file*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        // Shared doc links (/admin/docs/<path>): the no-script policy the
        // route sets. The global rule above would otherwise REPLACE it (the
        // last matching rule wins per key), which it silently did until Sep 25,
        // 2026, when public doc links made it matter: a committed <script>
        // must never run on our origin for anyone who opens a shared doc.
        // `:path+` (one or more segments) so the viewer page /admin/docs
        // itself, which needs its scripts, is not caught.
        source: "/admin/docs/:path+",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
          },
        ],
      },
      {
        // Allow microphone for Zoom embedded meetings on session pages
        source: "/e/:slug/session/:path*",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
        ],
      },
      {
        // The Blueprint's Speak button (Talk it through) listens through the browser's own speech
        // recognition, which the global microphone=() would block. Only this one page, only our origin.
        source: "/blueprint",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), interest-cohort=()" },
        ],
      },
    ];
  },

  // CRM "Companies" became "Accounts" (Oct 27, 2026). Old links and bookmarks
  // keep working. Not permanent, so browsers do not cache it and the rename
  // stays reversible. The API stays at /api/crm/companies.
  async redirects() {
    return [
      { source: "/crm/companies", destination: "/crm/accounts", permanent: false },
      { source: "/crm/companies/:companyId", destination: "/crm/accounts/:companyId", permanent: false },
      // The attendee portal moved to /my-account (Nov 9, 2026). /my-registration
      // is in every confirmation email ever sent, so it keeps working.
      { source: "/my-registration", destination: "/my-account", permanent: false },
      { source: "/my-registration/:path*", destination: "/my-account/:path*", permanent: false },
    ];
  },

  // The image optimiser (/_next/image) is public: it fetches and resizes
  // whatever a listed address serves, for anyone who asks. So an address goes
  // here only when our own pictures are on it: the exact host, the exact
  // folder, never a wildcard over a service anyone can sign up to (Dec 1,
  // 2026: the list held `*.supabase.co` and `*.eventsair.com`; no stored
  // picture was on Supabase, and every EventsAir one is in the folder below).
  // A deployment on the Supabase storage provider adds ITS OWN project host.
  // Pinned by __tests__/lib/next-config-image-hosts.test.ts.
  images: {
    // The list is checked on the address asked for, not on where it redirects
    // to. Neither address below redirects, so none is followed.
    maximumRedirects: 0,
    remotePatterns: [
      // Photos brought in from EventsAir before imports copied them to our own
      // storage: still shown from EventsAir's file store, from OUR account's
      // public folder there and nobody else's.
      {
        protocol: "https",
        hostname: "airdrive.eventsair.com",
        port: "",
        pathname: "/eventsairseasiaprod/production-meetingminds-public/**",
      },
      // Our own uploaded media is stored as ABSOLUTE URLs on the prod host
      // (e.g. https://events.meetingmindsgroup.com/uploads/media/.../x.jpg).
      // Even though it's same-origin, next/image treats an absolute URL as
      // remote and refuses to optimize a host that isn't allowlisted — which
      // silently broke public event/session banners. Scope to /uploads/** so
      // only our served-upload paths are eligible.
      {
        protocol: "https",
        hostname: "**.meetingmindsgroup.com",
        pathname: "/uploads/**",
      },
    ],
  },

  // Optimize barrel imports for large packages - reduces bundle size significantly
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-icons",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-dialog",
      "@radix-ui/react-select",
      "@radix-ui/react-tabs",
      "@radix-ui/react-avatar",
      "@radix-ui/react-tooltip",
      "@tiptap/react",
      "@tiptap/starter-kit",
      "@tiptap/extension-link",
      "@tiptap/extension-image",
      "@tiptap/extension-text-align",
      "@tiptap/extension-color",
      "@tiptap/extension-text-style",
      "@tiptap/extension-underline",
      "@tiptap/extension-placeholder",
    ],
  },

  // Exclude pdfkit from bundling — it uses __dirname for font files (Helvetica.afm)
  // which Turbopack rewrites to /ROOT/, breaking font resolution
  serverExternalPackages: ["pdfkit", "@anthropic-ai/sdk", "@zoom/meetingsdk", "openai"],

  // Transpile specific packages for better tree-shaking
  transpilePackages: ["@getbrevo/brevo"],

  // Enable Turbopack (default in Next.js 16)
  turbopack: {},
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Suppress source map upload logs unless in CI
  silent: !process.env.CI,

  // Disable telemetry
  telemetry: false,
});
