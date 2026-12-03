import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { findUserByEmail, scopeFromRequestHost } from "@/lib/tenant/user-lookup";
import { claimRecordsOnProvenAddress, confirmProvenAddress } from "@/lib/proven-address";
import { markSessionsRevoked } from "@/lib/session-revocation";
import { apiLogger } from "@/lib/logger";
import { checkRateLimit, getClientIp, hashVerificationToken } from "@/lib/security";
import { maskEmail } from "@/lib/mask-email";
import { revokeUserOAuthTokens } from "@/lib/mcp-oauth";

const resetPasswordSchema = z
  .object({
    token: z.string().min(1).max(256),
    email: z.string().email().max(255),
    password: z.string().min(6, "Password must be at least 6 characters").max(128),
    confirmPassword: z.string().min(6).max(128),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

function getPasswordResetIdentifier(email: string) {
  return `password-reset:${email.toLowerCase()}`;
}

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const ipRateLimit = checkRateLimit({
      key: `reset-password:post:ip:${clientIp}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });

    if (!ipRateLimit.allowed) {
      apiLogger.warn({ msg: "auth/reset-password:rate-limited", retryAfterSeconds: ipRateLimit.retryAfterSeconds, ip: clientIp });
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(ipRateLimit.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const validated = resetPasswordSchema.safeParse(body);

    if (!validated.success) {
        apiLogger.warn({ msg: "auth/reset-password:zod-validation-failed", errors: validated.error.flatten() });
      return NextResponse.json(
        { error: "Invalid input", details: validated.error.flatten() },
        { status: 400 }
      );
    }

    const { token, password } = validated.data;
    const email = validated.data.email.toLowerCase();
    const identifier = getPasswordResetIdentifier(email);
    const tokenHash = hashVerificationToken(token);

    const verificationToken = await db.verificationToken.findFirst({
      where: {
        identifier,
        token: tokenHash,
      },
    });

    if (!verificationToken) {
      apiLogger.warn({ msg: "auth/reset-password:invalid-token", email: maskEmail(email), ip: getClientIp(req) });
      return NextResponse.json(
        { error: "Invalid or expired reset link" },
        { status: 400 }
      );
    }

    if (verificationToken.expires < new Date()) {
      apiLogger.warn({ msg: "auth/reset-password:expired-token", email: maskEmail(email), ip: getClientIp(req) });
      await db.verificationToken.delete({
        where: {
          identifier_token: {
            identifier,
            token: tokenHash,
          },
        },
      });

      return NextResponse.json(
        { error: "Reset link has expired. Please request a new one." },
        { status: 400 }
      );
    }

    // The token proves the mailbox; the HOST proves the tenant. On the
    // platform one address may be two accounts, and VerificationToken is
    // keyed on the address alone, so the link's own domain is the only
    // thing that says which account this is for.
    const user = await findUserByEmail(
      await scopeFromRequestHost(req, "password reset: host did not resolve to a tenant"),
      email,
      { select: { id: true, organizationId: true } },
    );

    if (!user) {
      apiLogger.warn({ msg: "auth/reset-password:no-account", email: maskEmail(email), ip: getClientIp(req) });
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const proof = await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          // Revoke every existing session (Aug 11, 2026). Sessions are
          // stateless JWTs, so before this a password reset stopped the holder
          // getting a NEW token while leaving the one they already had fully
          // working — the opposite of what someone resetting a password after
          // a suspected compromise expects. Bumping the counter kills every
          // token minted before this moment, at its next re-validation, which
          // `markSessionsRevoked` below makes its next request.
          tokenVersion: { increment: 1 },
        },
      });
      // And every claude.ai connection, which never reads tokenVersion (G6).
      await revokeUserOAuthTokens(user.id, tx);
      // The link went to this address and a password was typed: the address
      // is proven, as it is when an invitation is accepted (owner, Dec 3,
      // 2026). An unconfirmed /signup account's details and consent, typed by
      // whoever signed up, are wiped first; the order is inside the helper.
      const proven = await confirmProvenAddress(tx, user.id, email);
      if (proven.profileCleared) apiLogger.info({ msg: "auth/reset-password:signup-profile-cleared", userId: user.id });

      await tx.verificationToken.delete({
        where: {
          identifier_token: {
            identifier,
            token: tokenHash,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          // org-null actors (registrants/reviewers) correctly stamp null here
          organizationId: user.organizationId,
          action: "PASSWORD_RESET",
          entityType: "User",
          entityId: user.id,
          changes: { email, ip: getClientIp(req), addressConfirmed: proven.confirmed },
        },
      });
      return proven;
    });

    // Sessions from before this moment end on their next request, on every
    // door: one of them may be whoever made this account on someone else's
    // address, and what is attached below is not theirs to see.
    markSessionsRevoked(user.id);

    // Newly confirmed: attach what was made on the address earlier. An
    // account confirmed before this reset attached its records then.
    const claimed = proof.confirmed
      ? await claimRecordsOnProvenAddress(req, { userId: user.id, email, door: "reset-password" })
      : { registrations: 0, speakers: 0 };

    apiLogger.info({
      msg: "auth/reset-password:done",
      userId: user.id,
      ip: getClientIp(req),
      addressConfirmed: proof.confirmed,
      linkedRegistrations: claimed.registrations,
      claimedSpeakers: claimed.speakers,
    });
    return NextResponse.json({
      success: true,
      message: "Password reset successful. You can now sign in.",
    });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error resetting password" });
    return NextResponse.json(
      { error: "Failed to reset password" },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const ipRateLimit = checkRateLimit({
      key: `reset-password:get:ip:${clientIp}`,
      limit: 30,
      windowMs: 15 * 60 * 1000,
    });

    if (!ipRateLimit.allowed) {
      apiLogger.warn({ msg: "auth/reset-password:rate-limited", retryAfterSeconds: ipRateLimit.retryAfterSeconds, ip: clientIp });
      return NextResponse.json(
        { valid: false, error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(ipRateLimit.retryAfterSeconds) } }
      );
    }

    const { searchParams } = new URL(req.url);
    const token = searchParams.get("token");
    const email = searchParams.get("email");

    if (!token || !email) {
      apiLogger.warn({ msg: "auth/reset-password:check-missing-params", ip: clientIp });
      return NextResponse.json(
        { valid: false, error: "Missing token or email" },
        { status: 400 }
      );
    }

    const normalizedEmail = email.toLowerCase();
    const identifier = getPasswordResetIdentifier(normalizedEmail);
    const tokenHash = hashVerificationToken(token);
    const verificationToken = await db.verificationToken.findFirst({
      where: {
        identifier,
        token: tokenHash,
      },
    });

    if (!verificationToken) {
      apiLogger.warn({ msg: "auth/reset-password:check-invalid-token", email: maskEmail(normalizedEmail), ip: clientIp });
      return NextResponse.json(
        { valid: false, error: "Invalid reset link" },
        { status: 400 }
      );
    }

    if (verificationToken.expires < new Date()) {
      apiLogger.warn({ msg: "auth/reset-password:check-expired-token", email: maskEmail(normalizedEmail), ip: clientIp });
      return NextResponse.json(
        { valid: false, error: "Reset link has expired" },
        { status: 400 }
      );
    }

    return NextResponse.json({ valid: true });
  } catch (error) {
    apiLogger.error({ err: error, msg: "Error validating reset token" });
    return NextResponse.json(
      { error: "Failed to validate reset link" },
      { status: 500 }
    );
  }
}
