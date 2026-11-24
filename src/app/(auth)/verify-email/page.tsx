"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { resendVerification, verifyEmail } from "@/features/auth/services/auth-api";
import { useAuth } from "@/features/auth/context/auth-context";
import { ApiError } from "@/lib/api-client";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const { user, refreshUser } = useAuth();

  const [status, setStatus] = useState<"loading" | "success" | "error" | "idle">(
    token ? "loading" : "idle",
  );
  const [message, setMessage] = useState<string>("");
  const [emailInput, setEmailInput] = useState<string>(user?.email ?? "");
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;

    let mounted = true;
    verifyEmail(token)
      .then(async (res) => {
        if (!mounted) return;
        setStatus("success");
        setMessage(res.message);
        await refreshUser().catch(() => {});
      })
      .catch((err) => {
        if (!mounted) return;
        setStatus("error");
        if (err instanceof ApiError && err.code === "INVALID_TOKEN") {
          setMessage("El enlace de verificación no es válido o ha expirado.");
        } else {
          setMessage("No se pudo verificar el correo electrónico.");
        }
      });

    return () => {
      mounted = false;
    };
  }, [token, refreshUser]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsResending(true);
    setResendMessage(null);
    try {
      const res = await resendVerification(emailInput || user?.email);
      setResendMessage(res.message);
    } catch {
      setResendMessage("Ocurrió un error al enviar el correo de verificación.");
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Verificación de correo
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Confirma tu cuenta para garantizar la seguridad de tus restaurantes
        </p>
      </div>

      {status === "loading" && (
        <div className="p-8 text-center space-y-3">
          <span className="w-8 h-8 border-3 border-emerald-600/30 border-t-emerald-600 rounded-full animate-spin inline-block" />
          <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
            Verificando tu dirección de correo...
          </p>
        </div>
      )}

      {status === "success" && (
        <div className="space-y-4">
          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-sm text-emerald-800 dark:text-emerald-300">
            <p className="font-semibold flex items-center gap-2">
              <span>✓</span>
              <span>¡Correo electrónico verificado exitosamente!</span>
            </p>
            <p className="mt-1 text-xs">{message}</p>
          </div>
          <Link
            href="/dashboard"
            className="w-full flex items-center justify-center py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
          >
            Ir al panel principal
          </Link>
        </div>
      )}

      {(status === "error" || status === "idle") && (
        <div className="space-y-5">
          {status === "error" && (
            <div className="p-3.5 text-sm font-medium text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl flex items-start gap-2.5">
              <span>⚠️</span>
              <span>{message}</span>
            </div>
          )}

          {resendMessage && (
            <div className="p-3.5 text-sm font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-start gap-2.5">
              <span>✉️</span>
              <span>{resendMessage}</span>
            </div>
          )}

          <form onSubmit={handleResend} className="space-y-4">
            <div>
              <label
                htmlFor="verify-email"
                className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Reenviar correo de verificación
              </label>
              <input
                id="verify-email"
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="chef@restaurante.com"
                required
                disabled={isResending}
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              disabled={isResending}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-60 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              {isResending ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Enviando enlace...</span>
                </>
              ) : (
                <span>Reenviar enlace de verificación</span>
              )}
            </button>
          </form>

          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 text-center">
            <Link
              href="/dashboard"
              className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
            >
              Continuar al panel principal →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-8">
          <span className="w-8 h-8 border-3 border-emerald-600/30 border-t-emerald-600 rounded-full animate-spin" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
