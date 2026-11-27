"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/features/auth/context/auth-context";
import { CreateTenantModal } from "@/features/auth/components/create-tenant-modal";

import { Overview } from "@/features/restaurant/overview";

export default function DashboardPage() {
  const { user, activeTenant, tenants } = useAuth();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const isEmailVerified = Boolean(user?.emailVerifiedAt);

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Email Verification Notice */}
      {!isEmailVerified && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <span className="text-base">✉️</span>
            <span>
              Tu dirección de correo electrónico aún no ha sido verificada. Confírmala para asegurar tu cuenta.
            </span>
          </div>
          <Link
            href="/verify-email"
            className="px-3 py-1.5 font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xl transition-colors shrink-0"
          >
            Verificar cuenta
          </Link>
        </div>
      )}

      {/* Tenant State / Onboarding Section */}
      {tenants.length === 0 ? (
        <div className="p-8 border-2 border-dashed border-zinc-300 dark:border-zinc-800 rounded-3xl bg-white dark:bg-zinc-900 text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center text-3xl">
            🍽️
          </div>
          <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
            Aún no tienes ningún restaurante asignado
          </h2>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
            Envía una solicitud para abrir tu espacio de trabajo. Cuando se apruebe, podrás gestionar tus insumos y recetas.
          </p>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="mt-6 inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 rounded-xl shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
          >
            <span>➕</span>
            <span>Solicitar mi primer restaurante</span>
          </button>
        </div>
      ) : activeTenant ? (
        <div className="p-6 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
                  {activeTenant.name}
                </h2>
                <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Rol: {activeTenant.role}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl transition-colors cursor-pointer"
              >
                + Añadir otro restaurante
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeTenant && <Overview key={activeTenant.id} tenantId={activeTenant.id} />}

      <CreateTenantModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </div>
  );
}
