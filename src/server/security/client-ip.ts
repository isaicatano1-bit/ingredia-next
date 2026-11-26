import "server-only";
import { isIP } from "node:net";
import { env } from "@/server/config/env";

// Enable only on a private listener behind a proxy that overwrites X-Real-IP.
export function getClientIp(request: Request): string {
  if (env.TRUST_PROXY_IP_HEADER !== "1") return "127.0.0.1";
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  return isIP(realIp) ? realIp : "127.0.0.1";
}
