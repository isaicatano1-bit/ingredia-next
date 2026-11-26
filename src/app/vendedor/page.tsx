import type { Metadata } from "next";
import { SellerPortal } from "@/features/sellers/seller-portal";

export const metadata: Metadata = { title: "Catálogo de vendedor | Ingredia" };

export default function SellerPage() {
  return <SellerPortal />;
}
