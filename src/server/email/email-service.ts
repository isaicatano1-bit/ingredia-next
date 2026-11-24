import "server-only";
import { env } from "@/server/config/env";

export type SendEmailOptions = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type EmailDeliveryResult = {
  success: boolean;
  messageId?: string;
};

export class EmailDeliveryError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

export interface EmailService {
  sendPasswordResetEmail(options: { to: string; resetUrl: string }): Promise<EmailDeliveryResult>;
  sendVerificationEmail(options: { to: string; verifyUrl: string }): Promise<EmailDeliveryResult>;
}

class ConsoleEmailProvider implements EmailService {
  async sendPasswordResetEmail({ to, resetUrl }: { to: string; resetUrl: string }): Promise<EmailDeliveryResult> {
    const timestamp = new Date().toISOString();
    // In development or test, output clear actionable link without leaking credentials
    console.info(`[EMAIL][${timestamp}] Password reset link for ${to}: ${resetUrl}`);
    return { success: true, messageId: `console-reset-${Date.now()}` };
  }

  async sendVerificationEmail({ to, verifyUrl }: { to: string; verifyUrl: string }): Promise<EmailDeliveryResult> {
    const timestamp = new Date().toISOString();
    console.info(`[EMAIL][${timestamp}] Email verification link for ${to}: ${verifyUrl}`);
    return { success: true, messageId: `console-verify-${Date.now()}` };
  }
}

class ProductionEmailProvider implements EmailService {
  async sendPasswordResetEmail({ to, resetUrl }: { to: string; resetUrl: string }): Promise<EmailDeliveryResult> {
    if (env.EMAIL_PROVIDER === "resend" && env.RESEND_API_KEY) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to,
          subject: "Restablece tu contraseña - Ingredia",
          html: `<p>Hola,</p><p>Has solicitado restablecer tu contraseña en Ingredia.</p><p><a href="${resetUrl}">Haz clic aquí para restablecer tu contraseña</a></p><p>Este enlace expirará en 1 hora.</p>`,
          text: `Hola,\n\nHas solicitado restablecer tu contraseña en Ingredia:\n${resetUrl}\n\nEste enlace expirará en 1 hora.`,
        }),
      });
      if (!response.ok) {
        throw new EmailDeliveryError(`Resend API error: ${response.statusText}`);
      }
      const data = await response.json() as { id: string };
      return { success: true, messageId: data.id };
    }

    // Fallback to Console Provider if external provider is not yet configured,
    // logging a prominent configuration warning
    console.warn(`[EMAIL] Warning: EMAIL_PROVIDER=${env.EMAIL_PROVIDER} requested but external transport is unconfigured. Falling back to console output.`);
    return new ConsoleEmailProvider().sendPasswordResetEmail({ to, resetUrl });
  }

  async sendVerificationEmail({ to, verifyUrl }: { to: string; verifyUrl: string }): Promise<EmailDeliveryResult> {
    if (env.EMAIL_PROVIDER === "resend" && env.RESEND_API_KEY) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to,
          subject: "Verifica tu correo electrónico - Ingredia",
          html: `<p>Bienvenido a Ingredia,</p><p>Por favor confirma tu dirección de correo electrónico:</p><p><a href="${verifyUrl}">Verificar mi correo electrónico</a></p><p>Este enlace expirará en 24 horas.</p>`,
          text: `Bienvenido a Ingredia,\n\nPor favor confirma tu dirección de correo electrónico:\n${verifyUrl}\n\nEste enlace expirará en 24 horas.`,
        }),
      });
      if (!response.ok) {
        throw new EmailDeliveryError(`Resend API error: ${response.statusText}`);
      }
      const data = await response.json() as { id: string };
      return { success: true, messageId: data.id };
    }

    console.warn(`[EMAIL] Warning: EMAIL_PROVIDER=${env.EMAIL_PROVIDER} requested but external transport is unconfigured. Falling back to console output.`);
    return new ConsoleEmailProvider().sendVerificationEmail({ to, verifyUrl });
  }
}

export const emailService: EmailService =
  env.NODE_ENV === "production" && env.EMAIL_PROVIDER !== "console"
    ? new ProductionEmailProvider()
    : new ConsoleEmailProvider();
