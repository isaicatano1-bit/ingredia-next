import type { Metadata } from "next";
import { AccountOnboarding } from "@/features/auth/components/account-onboarding";

export const metadata: Metadata = { title: "Elige tu espacio de trabajo | Ingredia" };

export default function WelcomePage() {
  return <AccountOnboarding />;
}
