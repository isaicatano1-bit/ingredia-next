import "server-only";

export function pgConnectionString(value: string): string {
  const url = new URL(value);
  if (url.searchParams.get("sslaccept") === "strict" && url.searchParams.get("sslmode") === "require") {
    const ca = url.searchParams.get("sslcert");
    if (ca && !url.searchParams.has("sslrootcert")) url.searchParams.set("sslrootcert", ca);
    // Prisma's sslcert is the server CA. node-postgres uses that name for a client certificate.
    url.searchParams.delete("sslcert");
    url.searchParams.delete("sslaccept");
    url.searchParams.set("sslmode", "verify-full");
  }
  return url.toString();
}
