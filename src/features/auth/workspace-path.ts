import type { SessionUser } from "./services/auth-api";

export function workspacePath(user: SessionUser) {
  if (user.globalRole === "PLATFORM_ADMIN") return "/admin";
  if (user.accountType === "SELLER") return "/vendedor";
  if (user.accountType === "RESTAURANT_OWNER") return "/dashboard";
  return "/bienvenida";
}
