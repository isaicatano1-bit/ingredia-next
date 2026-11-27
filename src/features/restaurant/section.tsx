"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useAuth } from "@/features/auth/context/auth-context";
import { sections } from "./sections";
import { Marketplace } from "./marketplace";
import { Ingredients } from "./ingredients";
import { Purchases } from "./purchases";
import { Recipes } from "./recipes";
import { Menu } from "./menu";
import { Status, secondary, subtle } from "./shared";

const components = { mercado: Marketplace, ingredientes: Ingredients, compras: Purchases, recetas: Recipes, menu: Menu };

export function RestaurantSection({ section }: { section: keyof typeof components }) {
  const { activeTenant } = useAuth();
  const metadata = sections.find((item) => item.id === section);
  const Component = components[section];

  if (!activeTenant) return <div className="space-y-3">
    <h1 className="text-2xl font-bold">{metadata?.label}</h1>
    <p className={subtle}>Selecciona un restaurante para continuar.</p>
    <Link className={secondary} href="/dashboard">Volver al resumen</Link>
  </div>;

  return <div className="space-y-5">
    <header>
      <h1 className="text-3xl font-bold tracking-tight">{metadata?.label}</h1>
      <p className={`mt-1 ${subtle}`}>{metadata?.description}</p>
    </header>
    <Suspense fallback={<Status loading />}>
      <Component key={activeTenant.id} tenantId={activeTenant.id} canEdit={activeTenant.role !== "MEMBER"} />
    </Suspense>
  </div>;
}
