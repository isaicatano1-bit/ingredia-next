"use client";

import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api-client";
import { submitTenantRequest } from "../services/auth-api";

type Props = { isOpen: boolean; onClose: () => void; onCreated?: () => void };

export function CreateTenantModal({ isOpen, onClose, onCreated }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!isOpen) return null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    const form = new FormData(event.currentTarget);
    const data = Object.fromEntries(form.entries());
    try {
      await submitTenantRequest({ businessName: String(data.businessName), businessType: String(data.businessType), country: String(data.country), city: String(data.city), legalName: String(data.legalName || "") || undefined, address: String(data.address || "") || undefined, contactPhone: String(data.contactPhone || "") || undefined, businessEmail: String(data.businessEmail || "") || undefined, description: String(data.description || "") || undefined });
      onCreated?.(); onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : "No se pudo enviar la solicitud."); }
    finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="tenant-request-title">
    <form onSubmit={submit} className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-start justify-between"><div><h2 id="tenant-request-title" className="text-xl font-bold">Solicitar restaurante</h2><p className="mt-1 text-sm text-zinc-500">Un administrador revisará los datos antes de crear el espacio de trabajo.</p></div><button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar">✕</button></div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="businessName" label="Nombre comercial *" required />
        <Field name="businessType" label="Tipo de negocio *" placeholder="Restaurante, cafetería…" required />
        <Field name="country" label="País *" required />
        <Field name="city" label="Ciudad *" required />
        <Field name="legalName" label="Razón social" />
        <Field name="businessEmail" label="Correo del negocio" type="email" />
        <Field name="contactPhone" label="Teléfono de contacto" />
        <Field name="address" label="Dirección" />
        <label className="sm:col-span-2"><span className="mb-1 block text-sm font-medium">Descripción</span><textarea name="description" maxLength={1000} rows={3} className="w-full rounded-lg border border-zinc-300 bg-transparent p-2.5 text-sm dark:border-zinc-700" /></label>
      </div>
      <div className="flex justify-end gap-3"><button type="button" onClick={onClose} disabled={busy} className="rounded-lg border px-4 py-2 text-sm">Cancelar</button><button disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Enviando…" : "Enviar solicitud"}</button></div>
    </form>
  </div>;
}

function Field({ name, label, required, type = "text", placeholder }: { name: string; label: string; required?: boolean; type?: string; placeholder?: string }) {
  return <label><span className="mb-1 block text-sm font-medium">{label}</span><input name={name} type={type} required={required} placeholder={placeholder} className="w-full rounded-lg border border-zinc-300 bg-transparent p-2.5 text-sm dark:border-zinc-700" /></label>;
}
