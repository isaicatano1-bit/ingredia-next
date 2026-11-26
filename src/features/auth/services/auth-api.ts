import { apiRequest } from "@/lib/api-client";
import type { SellerBusiness } from "@/features/sellers/catalog-types";

export type Credentials = { email: string; password: string };
export type AccountType = "SELLER" | "RESTAURANT_OWNER";
export type SessionUser = {
  id: string;
  email: string;
  emailVerifiedAt?: string | null;
  globalRole?: "USER" | "PLATFORM_ADMIN";
  accountType?: AccountType | null;
  sellerBusinesses?: SellerBusiness[];
};
export type TenantMembership = { id: string; name: string; role: "OWNER" | "ADMIN" | "MEMBER" };
export type CurrentUser = { user: SessionUser; tenants: TenantMembership[] };

export async function register(credentials: Credentials) {
  return (
    await apiRequest<{ data: { user: SessionUser } }>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(credentials),
    })
  ).data;
}

export async function login(credentials: Credentials) {
  return (
    await apiRequest<{ data: { user: SessionUser } }>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
    })
  ).data;
}

export const logout = () => apiRequest<void>("/api/v1/auth/logout", { method: "POST" });

export async function getCurrentUser() {
  return (await apiRequest<{ data: CurrentUser }>("/api/v1/auth/me")).data;
}

type AccountChoice =
  | { accountType: "RESTAURANT_OWNER" }
  | { accountType: "SELLER"; businessName: string; countryCode: string; currencyCode: string };

export async function completeOnboarding(choice: AccountChoice) {
  await apiRequest("/api/v1/auth/onboarding", {
    method: "POST",
    body: JSON.stringify(choice),
  });
}

export async function selectTenant(tenantId: string) {
  return (
    await apiRequest<{ data: { tenant: TenantMembership } }>("/api/v1/tenants/switch", {
      method: "POST",
      body: JSON.stringify({ tenantId }),
    })
  ).data.tenant;
}

export async function submitTenantRequest(data: { businessName: string; businessType: string; country: string; city: string; legalName?: string; address?: string; contactPhone?: string; businessEmail?: string; description?: string }) {
  return (await apiRequest<{ data: { id: string; status: string } }>("/api/v1/tenant-requests", { method: "POST", body: JSON.stringify(data) })).data;
}

export async function forgotPassword(email: string) {
  return (
    await apiRequest<{ data: { message: string } }>("/api/v1/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    })
  ).data;
}

export async function resetPassword(token: string, password: string) {
  return (
    await apiRequest<{ data: { success: boolean; message: string } }>("/api/v1/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    })
  ).data;
}

export async function verifyEmail(token: string) {
  return (
    await apiRequest<{ data: { success: boolean; message: string } }>("/api/v1/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token }),
    })
  ).data;
}

export async function resendVerification(email?: string) {
  return (
    await apiRequest<{ data: { message: string; alreadyVerified?: boolean } }>("/api/v1/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email }),
    })
  ).data;
}

export async function revokeAllSessions() {
  return (
    await apiRequest<{ data: { success: boolean; message: string } }>("/api/v1/auth/revoke-all-sessions", {
      method: "POST",
    })
  ).data;
}
