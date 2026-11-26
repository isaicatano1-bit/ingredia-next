import "server-only";
import { z } from "zod";
import { isNewPasswordValid, MAX_PASSWORD_BYTES, passwordByteLength } from "@/lib/password-policy.mjs";

const newPasswordSchema = z.string().refine(isNewPasswordValid, "Use at least 12 characters and at most 72 UTF-8 bytes.");

export const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1, "Password is required.").refine((value) => passwordByteLength(value) <= MAX_PASSWORD_BYTES),
}).strict();

export const registerSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: newPasswordSchema,
}).strict();

export const credentialsSchema = registerSchema;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
}).strict();

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(32).max(128),
  password: newPasswordSchema,
}).strict();

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(32).max(128),
}).strict();

export const resendVerificationSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
}).strict();

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type Credentials = RegisterInput;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
