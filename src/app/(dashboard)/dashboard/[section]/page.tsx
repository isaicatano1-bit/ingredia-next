import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RestaurantSection } from "@/features/restaurant/section";
import { sections } from "@/features/restaurant/sections";

export function generateStaticParams() {
  return sections.map(({ id }) => ({ section: id }));
}

export default function RestaurantPage({ params }: { params: Promise<{ section: string }> }) {
  return <Suspense fallback={<p role="status">Cargando…</p>}><SectionPage params={params} /></Suspense>;
}

async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const selected = sections.find((item) => item.id === section);
  if (!selected) notFound();
  return <RestaurantSection section={selected.id} />;
}
