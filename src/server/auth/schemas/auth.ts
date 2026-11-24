import "server-only";
import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1, "Password is required.").max(128),
}).strict();

export const registerSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(12, "Password must be at least 12 characters.")
    .max(128)
    .refine((value) => new TextEncoder().encode(value).byteLength <= 72, "Password must be at most 72 UTF-8 bytes."),
}).strict();

export const credentialsSchema = registerSchema;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
}).strict();

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(32).max(128),
  password: z
    .string()
    .min(12, "Password must be at least 12 characters.")
    .max(128)
    .refine((value) => new TextEncoder().encode(value).byteLength <= 72, "Password must be at most 72 UTF-8 bytes."),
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
