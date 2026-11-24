"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { forgotPassword } from "@/features/auth/services/auth-api";
import { ApiError } from "@/lib/api-client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Por favor, ingresa tu correo electrónico.");
      return;
    }

    setIsSubmitting(true);
    try {
      await forgotPassword(trimmedEmail);
      setIsSuccess(true);
    } catch (err) {
      if (err instanceof ApiError && (err.code === "RATE_LIMITED" || err.status === 429)) {
        setErrorMessage("Demasiadas solicitudes de recuperación. Por favor, espera antes de reintentar.");
      } else {
        setErrorMessage("Ocurrió un error al procesar tu solicitud. Por favor intenta de nuevo.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Recuperar contraseña
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Te enviaremos un enlace seguro para restablecer el acceso a tu cuenta
        </p>
      </div>

      {isSuccess ? (
        <div className="space-y-4">
          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-sm text-emerald-800 dark:text-emerald-300">
            <div className="font-semibold mb-1 flex items-center gap-2">
              <span>✉️</span>
              <span>Solicitud enviada</span>
            </div>
            <p className="leading-relaxed">
              Si existe una cuenta asociada a <strong>{email}</strong>, recibirás un correo con las instrucciones y el enlace para restablecer tu contraseña.
            </p>
            <p className="mt-2 text-xs text-emerald-700/80 dark:text-emerald-400/80">
              El enlace es de un solo uso y expirará en 1 hora.
            </p>
          </div>

          <Link
            href="/login"
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-zinc-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl transition-colors"
          >
            Volver a Iniciar sesión
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errorMessage && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3.5 text-sm font-medium text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl flex items-start gap-2.5"
            >
              <span className="text-base leading-none">⚠️</span>
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="forgot-email"
              className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Correo electrónico
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isSubmitting}
              placeholder="chef@restaurante.com"
              className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all disabled:opacity-50"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full flex items-center justify-center gap-2 mt-2 py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Enviando enlace seguro...</span>
              </>
            ) : (
              <span>Enviar enlace de recuperación</span>
            )}
          </button>

          <div className="mt-6 pt-5 border-t border-zinc-100 dark:border-zinc-800 text-center">
            <Link
              href="/login"
              className="text-sm font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
            >
              ← Volver al inicio de sesión
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}
