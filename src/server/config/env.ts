import "server-only";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().optional(),
  DIRECT_URL: z.string().url().optional(),
  TENANT_PROVISIONING_DATABASE_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(32).optional(),
  RATE_LIMIT_REDIS_URL: z.string().url().optional(),
  APP_BASE_URL: z.string().optional(),
  EMAIL_FROM: z.string().email().default("noreply@ingredia.com"),
  EMAIL_PROVIDER: z.enum(["console", "smtp", "resend"]).default("console"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  TRUST_PROXY_IP_HEADER: z.enum(["0", "1"]).default("0"),
});

export const env = envSchema.parse(process.env);
