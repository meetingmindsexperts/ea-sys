import NextAuth, { CredentialsSignin } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { authLogger } from "@/lib/logger";
import { getClientIp } from "@/lib/security";
import { recordLoginEvent, readUserAgent } from "@/lib/login-audit";
import {
  isLoginBlocked,
  recordLoginFailure,
  clearLoginFailures,
} from "@/lib/login-throttle";
import { touchLastSeen, LAST_SEEN_STAMP_INTERVAL_MS } from "@/lib/active-users";
import { decideSessionValidity } from "@/lib/session-validity";
import { PROCESS_STARTED_AT, sessionsJustRevoked } from "@/lib/session-revocation";
import { findUserByEmail, scopeFromRequestHost } from "@/lib/tenant/user-lookup";
import { isTeamRole } from "@/lib/team-roles";
import { signInNeedsConfirmation } from "@/lib/account-signup";
import authConfig, { mapTokenToSessionUser, SESSION_CONFIG } from "./auth.config";
import { procurementGrantsFromRow } from "@/lib/procurement-visibility";
import {
  COOKIE_WARN_BYTES,
  estimatedCookieBytes,
  extraAreasForToken,
  permissionsForHeldSets,
  readHeldSets,
  type HeldSet,
} from "@/lib/permissions/session-permissions";

/**
 * The person's live custom roles as `[id, version]` pairs, for the JWT (custom
 * roles Phase 1 slice 3, Oct 1 2026). The KEYS no longer ride the cookie: the
 * session callback resolves them from these pairs through a per-process cache
 * keyed on id and version (session-permissions.ts), so the cookie stops growing
 * with every role a person holds (INC-006).
 *
 * A SECOND READ, deliberately, rather than nesting `permissionSets` into the
 * User selects above. `UserPermissionSet` is policied and `User` is not (it is
 * read to ESTABLISH identity, so it cannot be protected by identity), and the
 * authentication path has no tenant lane yet; `readHeldSets` borrows the lane
 * from the organisation on the row we just read.
 *
 * Never throws. Null means "could not read": at sign-in that becomes no roles
 * (every predicate on its legacy arm, the access the person had before custom
 * roles existed), and on a refresh the pairs already in the token are kept,
 * the same rule the role itself follows on a pooler blip.
 */
async function heldSetsForToken(userId: string, organizationId: string | null | undefined): Promise<HeldSet[] | null> {
  if (!organizationId) return [];
  try {
    return await readHeldSets(organizationId, userId);
  } catch (err) {
    authLogger.warn({ err, msg: "auth:permissions-read-failed", userId });
    return null;
  }
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  // Which login page this came from — a display label for the sign-in history,
  // NOT a security boundary (the client supplies it), hence no MOBILE value
  // here: the mobile app has its own route and stamps its own surface. Absent
  // means the dashboard.
  surface: z.enum(["DASHBOARD", "EVENT_PAGE"]).optional(),
});

/**
 * Thrown when the failed-attempt throttle is engaged.
 *
 * The `code` lands in the response so the login page can say "wait a few
 * minutes" instead of the misleading "invalid email or password" — a locked-out
 * admin who knows their password otherwise has no idea what is happening.
 *
 * This leaks nothing: the throttle counts failures per EMAIL regardless of
 * whether that address has an account, so being told you are throttled reveals
 * no information about whether the account exists.
 */
class RateLimitedSignin extends CredentialsSignin {
  code = "RateLimited";
}

/**
 * Correct password, but the account was made at /signup and its address is
 * not confirmed yet (account-signup.ts). The sign-in page then offers to send
 * the link again. Only reachable with the right password, so it tells nobody
 * else that the account exists.
 */
class EmailUnconfirmedSignin extends CredentialsSignin {
  code = "EmailUnconfirmed";
}

/**
 * `getClientIp` expects a real `Request`. Auth.js does hand one to `authorize`,
 * but this runs on the critical path of signing in, so a shape surprise across
 * an Auth.js upgrade must degrade to "unknown IP" rather than break login.
 */
function safeClientIp(request: Request | undefined): string {
  try {
    return request ? getClientIp(request) : "unknown";
  } catch {
    return "unknown";
  }
}

export const {
  handlers: { GET, POST },
  auth,
  signIn,
  signOut,
} = NextAuth({
  adapter: PrismaAdapter(db) as ReturnType<typeof PrismaAdapter>,
  // Shared with the Edge instance in proxy.ts. See SESSION_CONFIG in
  // auth.config.ts for the lifetime and for why it is declared there rather
  // than inline here. Do NOT re-inline a lifetime here: both instances write
  // the same cookie, and the one that stayed silent silently won at 30 days.
  session: SESSION_CONFIG,
  // Trust the host header from Vercel/proxies
  trustHost: true,
  pages: authConfig.pages,
  // Override providers with full implementation (Node.js runtime)
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        surface: { label: "Surface", type: "text" },
      },
      async authorize(credentials, request) {
        const validated = loginSchema.safeParse(credentials);
        if (!validated.success) {
          // A malformed payload can't authenticate against anything, so there
          // is no subject worth recording — but it must not be silent.
          authLogger.warn({
            msg: "auth:login-invalid-input",
            fieldErrors: validated.error.flatten().fieldErrors,
          });
          return null;
        }

        const email = validated.data.email.toLowerCase();
        const surface = validated.data.surface ?? "DASHBOARD";
        const ipAddress = safeClientIp(request);
        const userAgent = readUserAgent(request);

        // Look the account up FIRST so every outcome below — including a
        // throttled one — can be attributed to the right user and org. Without
        // this, a blocked attack on a real account would be recorded with a
        // null organizationId and therefore be invisible in the org-scoped
        // admin view, which is precisely the case an admin needs to see. This
        // is a single indexed lookup; the expensive step (bcrypt) still sits
        // behind the throttle.
        // The tenant comes from the HOST, because the credential cannot supply
        // it: on the platform an address may exist in two tenants, so "which
        // account is this?" is only answerable once we know which front door
        // they walked through (docs/PLATFORM_DECISIONS.md §6, trap 2). The
        // resolver is micro-cached per container, so this costs a DB query
        // once a minute, not once a login. On master it resolves to
        // DEFAULT_ORG_ID and the lookup behaves exactly as the previous global
        // one, because email is still globally unique there.
        const user = await findUserByEmail(
          await scopeFromRequestHost(request, "sign-in: host did not resolve to a tenant"),
          email,
          {
            select: {
              id: true,
              email: true,
              passwordHash: true,
              firstName: true,
              lastName: true,
              role: true,
              // Session revocation counter — stamped into the token below and
              // compared on every periodic re-validation. See the jwt callback.
              tokenVersion: true,
              hrAccess: true,
              procurementRequest: true,
              procurementApproveCeilingAed: true,
              procurementApproveUnlimited: true,
              procurementSettle: true,
              deactivatedAt: true,
              emailConfirmedAt: true,
              organizationId: true,
              organization: {
                select: { name: true },
              },
            },
          },
        );

        // ── Throttle: refuse before bcrypt so a flood costs us nothing ──
        const throttle = isLoginBlocked(email, ipAddress);
        if (throttle.blocked) {
          authLogger.warn({
            msg: "auth:login-throttled",
            email,
            ipAddress,
            reason: throttle.reason,
            retryAfterSeconds: throttle.retryAfterSeconds,
            userId: user?.id ?? null,
          });
          void recordLoginEvent({
            email,
            outcome: "BLOCKED_RATE_LIMIT",
            surface,
            userId: user?.id ?? null,
            organizationId: user?.organizationId ?? null,
            ipAddress,
            userAgent,
          });
          throw new RateLimitedSignin();
        }

        if (!user) {
          authLogger.warn({ msg: "auth:login-unknown-email", email, ipAddress });
          recordLoginFailure(email, ipAddress);
          void recordLoginEvent({
            email,
            outcome: "FAILED_UNKNOWN_EMAIL",
            surface,
            ipAddress,
            userAgent,
          });
          return null;
        }

        if (!user.passwordHash) {
          // Shouldn't happen — the column is non-nullable — but if it ever
          // does, this address IS known, so recording it as an unknown one
          // would tell an admin investigating a run of failures that nobody is
          // being targeted when somebody is.
          authLogger.error({
            msg: "auth:login-no-password-hash",
            email,
            ipAddress,
            userId: user.id,
          });
          recordLoginFailure(email, ipAddress);
          void recordLoginEvent({
            email,
            outcome: "FAILED_PASSWORD",
            surface,
            userId: user.id,
            organizationId: user.organizationId,
            ipAddress,
            userAgent,
          });
          return null;
        }

        // Verify password
        const isValidPassword = await bcrypt.compare(
          validated.data.password,
          user.passwordHash
        );

        if (!isValidPassword) {
          authLogger.warn({
            msg: "auth:login-bad-password",
            email,
            ipAddress,
            userId: user.id,
          });
          recordLoginFailure(email, ipAddress);
          void recordLoginEvent({
            email,
            outcome: "FAILED_PASSWORD",
            surface,
            userId: user.id,
            organizationId: user.organizationId,
            ipAddress,
            userAgent,
          });
          return null;
        }

        // Deactivated accounts cannot sign in, even with the right password.
        // Checked AFTER the password so the response cannot be used to probe
        // which addresses are deactivated: a wrong password on a deactivated
        // account still reads as a wrong password.
        //
        // The failure counter is deliberately NOT cleared and NOT incremented.
        // Not incremented because they proved they know the password, so this
        // is not an attack; not cleared because clearing is a reward for a
        // successful sign-in, and this is not one.
        if (user.deactivatedAt) {
          authLogger.warn({
            msg: "auth:login-deactivated",
            email,
            ipAddress,
            userId: user.id,
            deactivatedAt: user.deactivatedAt.toISOString(),
          });
          void recordLoginEvent({
            email,
            outcome: "BLOCKED_DEACTIVATED",
            surface,
            userId: user.id,
            organizationId: user.organizationId,
            ipAddress,
            userAgent,
          });
          return null;
        }

        // An account made at /signup signs in only once its address is
        // confirmed (owner, Nov 5 2026). After the password, like deactivation,
        // so only its holder learns why. No LoginEvent: the outcome enum has no
        // value for it, and adding one is a migration an older image cannot read.
        if (await signInNeedsConfirmation(user)) {
          authLogger.warn({ msg: "auth:login-email-unconfirmed", email, ipAddress, userId: user.id });
          throw new EmailUnconfirmedSignin();
        }

        // Two typos followed by a success should leave no trace, so the email
        // bucket is cleared. The IP bucket deliberately is not — see
        // login-throttle.ts.
        clearLoginFailures(email);
        void recordLoginEvent({
          email,
          outcome: "SUCCESS",
          surface,
          userId: user.id,
          organizationId: user.organizationId,
          ipAddress,
          userAgent,
        });
        // Mark them online straight away. The JWT callback's periodic block
        // won't fire for another 5 minutes (signing in resets its clock), so
        // without this a person who just logged in would read as offline for
        // the first five minutes of their session.
        void touchLastSeen(user.id);

        // Return user object with required id
        return {
          id: user.id,
          email: user.email,
          name: `${user.firstName} ${user.lastName}`,
          role: user.role,
          tokenVersion: user.tokenVersion,
          hrAccess: user.hrAccess,
          ...procurementGrantsFromRow(user),
          heldRoles: (await heldSetsForToken(user.id, user.organizationId)) ?? [],
          organizationId: user.organizationId ?? null,
          organizationName: user.organization?.name ?? null,
          firstName: user.firstName,
          lastName: user.lastName,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn() {
      return true;
    },
    async jwt({ token, user, trigger }) {
      // On sign in, populate token from user object
      // The org logo and colour left the session on Sep 30, 2026: nothing read
      // them (the sidebar uses useOrgBranding) and every byte of this cookie
      // rides every request (INC-006). Strip them from cookies issued before,
      // so existing sessions shrink on their next refresh, not their next login.
      delete token.organizationLogo;
      delete token.organizationPrimaryColor;
      // The permission KEYS left the cookie on Oct 1, 2026 (Phase 1 slice 3):
      // the token carries `heldRoles` and the session callback resolves
      // the keys. `procurementGrantsFromRow` writes the field as undefined, and
      // cookies issued before carry the full list; both are dropped below,
      // after every assignment, so the cookie shrinks on its next refresh.

      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.organizationId = user.organizationId ?? null;
        token.organizationName = user.organizationName ?? null;
        token.firstName = user.firstName;
        token.lastName = user.lastName;
        token.tokenVersion = user.tokenVersion ?? 0;
        token.hrAccess = user.hrAccess ?? false;
        Object.assign(token, procurementGrantsFromRow(user));
        token.heldRoles = user.heldRoles ?? [];
        token.roleCheckedAt = Date.now();
      }

      // On explicit session update (e.g., after org settings change), refetch data
      if (trigger === "update" && token.id) {
        const dbUser = await db.user.findUnique({
          where: { id: token.id as string },
          include: { organization: { select: { name: true } } },
        });
        if (dbUser) {
          token.organizationName = dbUser.organization?.name ?? null;
          token.firstName = dbUser.firstName;
          token.lastName = dbUser.lastName;
          token.role = dbUser.role;
          token.hrAccess = dbUser.hrAccess;
          Object.assign(token, procurementGrantsFromRow(dbUser));
          const held = await heldSetsForToken(dbUser.id, dbUser.organizationId);
          if (held) token.heldRoles = held;
          token.roleCheckedAt = Date.now();
        }
      }

      // ── Periodic role re-validation (every 5 minutes) ──
      // Prevents stale JWT tokens retaining old roles after admin changes.
      // Lightweight query: selects only `role` by primary key.
      const ROLE_CHECK_INTERVAL = LAST_SEEN_STAMP_INTERVAL_MS; // 5 minutes
      const lastChecked = (token.roleCheckedAt as number) || 0;
      // A cookie last re-read BEFORE this process started was re-read by
      // another one (the server before a restart or a deploy), which may have
      // held a revocation mark this process never saw (session-revocation.ts).
      // Such a cookie is due at once. The steady state is unchanged: after its
      // five minutes it was due anyway.
      const dueForPeriodicCheck = Date.now() - lastChecked > ROLE_CHECK_INTERVAL || lastChecked < PROCESS_STARTED_AT;

      // Internal staff are re-validated on EVERY request so that deactivating
      // someone takes effect immediately rather than within 5 minutes (Aug 11,
      // 2026). `isTeamRole` reads the token, so deciding this costs nothing.
      //
      // The split is deliberate. Staff are tens of people, so a primary-key
      // lookup of three small columns per request is noise. Registrants and
      // attendees are thousands — the webinar presence heartbeat alone is
      // ~140 req/s at 5,000 attendees — and they are not a population you
      // "deactivate" anyway, so they keep the 5-minute cycle. One auth policy
      // for both populations is what would have made this expensive.
      //
      // If the pool ever objects, the lever is a short in-process cache on this
      // lookup (the `lobby-status` 3s micro-cache pattern), NOT reverting to
      // the periodic check.
      const isStaff = isTeamRole(token.role as string | undefined);
      // A password reset or an accepted invitation just revoked this account's
      // sessions: re-read it now, not within five minutes. Both doors confirm
      // the address and attach the person's earlier records, which an older
      // session must never see (session-revocation.ts; Dec 3, 2026).
      const justRevoked = !!token.id && sessionsJustRevoked(token.id as string);

      if (token.id && (isStaff || dueForPeriodicCheck || justRevoked)) {
        // Presence stays on the 5-minute clock even for staff: it is what
        // drives "who is online now", and one write per user per 5 min is the
        // whole reason `lastSeenAt` was cheap enough to put on the User row.
        // Fire-and-forget — presence must never delay authentication, and
        // `touchLastSeen` never throws.
        if (dueForPeriodicCheck) {
          void touchLastSeen(token.id as string);
        }

        try {
          const dbUser = await db.user.findUnique({
            where: { id: token.id as string },
            select: {
              role: true,
              tokenVersion: true,
              deactivatedAt: true,
              hrAccess: true,
              procurementRequest: true,
              procurementApproveCeilingAed: true,
              procurementApproveUnlimited: true,
              procurementSettle: true,
            },
          });

          // The truth table lives in `decideSessionValidity` (pure, unit
          // tested). Returning null from this callback signs the holder out.
          //
          // Deliberately distinct from the `catch` below: a confirmed answer
          // ("no such user") is not the same as the ABSENCE of one (a thrown
          // pooler error). Treating a blip as a deletion would sign the whole
          // company out, so the catch keeps the cached role on purpose.
          const decision = decideSessionValidity(
            dbUser,
            token.tokenVersion as number | undefined,
          );
          if (decision.action === "invalidate") {
            authLogger.warn({
              msg: "auth:session-invalidated",
              reason: decision.reason,
              userId: token.id,
              tokenVersion: (token.tokenVersion as number | undefined) ?? 0,
              currentVersion: dbUser?.tokenVersion ?? null,
            });
            return null;
          }

          token.role = decision.role;
          // Only when the row was actually read. The catch below keeps the
          // cached role on a pooler blip for the same reason, and silently
          // revoking somebody's HR access because a query failed would be the
          // same mistake in the other direction.
          if (dbUser) {
            token.hrAccess = dbUser.hrAccess;
            Object.assign(token, procurementGrantsFromRow(dbUser));
            // Refreshed on the SAME five-minute cycle as the role and the
            // grants: archiving a role takes effect within five minutes here,
            // and immediately at the two decision-time reads where staleness
            // would cost money.
            const held = await heldSetsForToken(token.id as string, token.organizationId as string | null);
            if (held) token.heldRoles = held;
          }
          // Only the periodic pass moves the clock. If a staff per-request
          // check refreshed it, `dueForPeriodicCheck` would never come true
          // for staff and they would stop being stamped as online.
          if (dueForPeriodicCheck) {
            token.roleCheckedAt = Date.now();
          }
        } catch (error) {
          authLogger.warn({ err: error, msg: "Role re-validation DB error, continuing with cached role", userId: token.id });
        }
      }

      delete token.procurementPermissions;

      // Areas a held custom role adds (a CRM User whose role adds sponsors
      // works events), for the middleware's page confinement. Recomputed
      // whenever heldRoles can change: sign-in, an explicit update, every
      // staff request (heldRoles is re-read on each, review L1) and the
      // 5-minute pass. Cheap: the keys come from a per-version cache, and a
      // role custom roles cannot extend asks nothing. A failed lookup keeps
      // the previous value rather than shrinking access on a blip (L2).
      if (user || trigger === "update" || isStaff || dueForPeriodicCheck) {
        const extra = await extraAreasForToken(
          token.role as string | undefined,
          token.organizationId as string | null | undefined,
          token.heldRoles as HeldSet[] | undefined,
        );
        if (extra) token.extraAreas = extra;
        else authLogger.warn({ msg: "auth:extra-areas-kept-on-lookup-failure", userId: token.id });
      }

      // ROADMAP "Session cookie size" option 4: see the cookie growing long
      // before nginx refuses it (INC-006 was a 4k header buffer). Checked on
      // sign-in and on the five-minute pass only, so a staff member's
      // per-request refresh never logs it twice a second.
      if (user || dueForPeriodicCheck) {
        const bytes = estimatedCookieBytes(token);
        if (bytes > COOKIE_WARN_BYTES) {
          authLogger.warn({
            msg: "auth:session-cookie-large",
            userId: token.id,
            estimatedBytes: bytes,
            heldRoles: Array.isArray(token.heldRoles) ? token.heldRoles.length : 0,
          });
        }
      }

      return token;
    },
    async session({ session, token }) {
      const mapped = mapTokenToSessionUser(session, token);
      // Node only (this callback serves the app's `auth()` and
      // /api/auth/session); the Edge middleware's mapper does not resolve
      // permissions and nothing there reads them. Cache hits cost no query.
      if (mapped.user) {
        // For the access rules that must catch a revoked session at once
        // (registrant-access.ts) rather than at its next 5-minute
        // re-validation. Also reaches /api/auth/session: a counter, not a secret.
        mapped.user.tokenVersion = (token?.tokenVersion as number | undefined) ?? 0;
        mapped.user.procurementPermissions = await permissionsForHeldSets(
          token?.organizationId as string | null | undefined,
          token?.heldRoles as HeldSet[] | undefined,
        );
      }
      return mapped;
    },
  },
});
