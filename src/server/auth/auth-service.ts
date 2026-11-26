import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/server/database/prisma";
import { AppError } from "@/server/api/errors/app-error";
import { hashPassword, verifyPassword } from "@/server/security/password";
import { emailService } from "@/server/email/email-service";
import { env } from "@/server/config/env";
import type {
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from "@/server/auth/schemas/auth";

function resolveAppBaseUrl(overrideUrl?: string): string {
  if (env.APP_BASE_URL) return env.APP_BASE_URL.replace(/\/$/, "");
  if (overrideUrl) return overrideUrl.replace(/\/$/, "");
  return "http://localhost:3000";
}

export async function register(credentials: RegisterInput, appBaseUrlInput?: string) {
  const passwordHash = await hashPassword(credentials.password);
  const appBaseUrl = resolveAppBaseUrl(appBaseUrlInput);

  try {
    const user = await prisma.user.create({
      data: {
        email: credentials.email,
        passwordHash,
        sessionVersion: 1,
        emailVerifiedAt: null,
      },
      select: {
        id: true,
        email: true,
        sessionVersion: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });

    // Generate single-use verification token (24h)
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    // Send verification email asynchronously
    const verifyUrl = `${appBaseUrl}/verify-email?token=${rawToken}`;
    void emailService.sendVerificationEmail({ to: user.email, verifyUrl }).catch((err) => {
      console.error("[EMAIL] Failed to send verification email during register:", err);
    });

    return user;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("An account with this email already exists.", 409, "ACCOUNT_EXISTS");
    }
    throw error;
  }
}

export async function authenticateCredentials(credentials: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: credentials.email },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      sessionVersion: true,
      emailVerifiedAt: true,
      createdAt: true,
    },
  });

  // Execute dummy hash calculation when user does not exist to mitigate timing attacks
  const valid = user
    ? await verifyPassword(credentials.password, user.passwordHash)
    : await hashPassword(credentials.password).then(() => false);

  if (!user || !valid) {
    throw new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
  }

  return {
    id: user.id,
    email: user.email,
    sessionVersion: user.sessionVersion,
    emailVerifiedAt: user.emailVerifiedAt,
    createdAt: user.createdAt,
  };
}

export async function requestPasswordReset(email: string, appBaseUrlInput?: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const appBaseUrl = resolveAppBaseUrl(appBaseUrlInput);

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, email: true },
  });

  if (user) {
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Clean up any unconsumed tokens for this user first
    await prisma.passwordResetToken.deleteMany({
      where: { userId: user.id, usedAt: null },
    });

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    const resetUrl = `${appBaseUrl}/reset-password?token=${rawToken}`;
    void emailService.sendPasswordResetEmail({ to: user.email, resetUrl }).catch((err) => {
      console.error("[EMAIL] Failed to send password reset email:", err);
    });
  }

  // Always return generic response to prevent account enumeration
  return {
    message: "If an account with that email exists, password reset instructions have been sent.",
  };
}

export async function resetPassword(input: ResetPasswordInput) {
  const tokenHash = createHash("sha256").update(input.token.trim()).digest("hex");

  const record = await prisma.passwordResetToken.findFirst({
    where: {
      tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
  });

  if (!record) {
    throw new AppError("The password reset token is invalid or has expired.", 400, "INVALID_TOKEN");
  }

  const passwordHash = await hashPassword(input.password);

  const now = new Date();
  try {
    await prisma.$transaction([
      prisma.passwordResetToken.update({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      }),
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, passwordChangedAt: now, sessionVersion: { increment: 1 } },
      }),
    ]);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") {
      throw new AppError("The password reset token is invalid or has expired.", 400, "INVALID_TOKEN");
    }
    throw error;
  }

  return {
    success: true,
    message: "Password has been successfully reset. Please log in with your new password.",
  };
}

export async function verifyEmail(token: string) {
  const tokenHash = createHash("sha256").update(token.trim()).digest("hex");

  const record = await prisma.emailVerificationToken.findFirst({
    where: {
      tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
  });

  if (!record) {
    throw new AppError("The email verification token is invalid or has expired.", 400, "INVALID_TOKEN");
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { emailVerifiedAt: new Date() },
    }),
    prisma.emailVerificationToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
  ]);

  return {
    success: true,
    message: "Email has been successfully verified.",
  };
}

export async function resendVerificationEmail(
  identifier: { userId?: string; email?: string },
  appBaseUrlInput?: string,
) {
  const appBaseUrl = resolveAppBaseUrl(appBaseUrlInput);

  let user = null;
  if (identifier.userId) {
    user = await prisma.user.findUnique({
      where: { id: identifier.userId },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
  } else if (identifier.email) {
    user = await prisma.user.findUnique({
      where: { email: identifier.email.trim().toLowerCase() },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
  }

  if (!user) {
    return {
      message: "If your account is not yet verified, a verification link has been sent.",
      alreadyVerified: false,
    };
  }

  if (user.emailVerifiedAt) {
    return {
      message: "This email address is already verified.",
      alreadyVerified: true,
    };
  }

  // Delete older unused verification tokens for this user
  await prisma.emailVerificationToken.deleteMany({
    where: { userId: user.id, usedAt: null },
  });

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  const verifyUrl = `${appBaseUrl}/verify-email?token=${rawToken}`;
  void emailService.sendVerificationEmail({ to: user.email, verifyUrl }).catch((err) => {
    console.error("[EMAIL] Failed to resend verification email:", err);
  });

  return {
    message: "If your account is not yet verified, a verification link has been sent.",
    alreadyVerified: false,
  };
}

export async function revokeAllSessions(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
  });
  return { success: true };
}
