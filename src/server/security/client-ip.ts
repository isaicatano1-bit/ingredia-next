import "server-only";

const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_REGEX = /^(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}$|^::1$|^::$/;

/**
 * Safely extracts and validates the client IP from request headers.
 * Does not trust arbitrary injected headers if they do not match valid IP patterns.
 */
export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    // Leftmost address is the original client IP in standard reverse proxies
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp && (IPV4_REGEX.test(firstIp) || IPV6_REGEX.test(firstIp))) {
      return firstIp;
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && (IPV4_REGEX.test(realIp) || IPV6_REGEX.test(realIp))) {
    return realIp;
  }

  const cfConnectingIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfConnectingIp && (IPV4_REGEX.test(cfConnectingIp) || IPV6_REGEX.test(cfConnectingIp))) {
    return cfConnectingIp;
  }

  return "127.0.0.1";
}
