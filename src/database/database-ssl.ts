/**
 * Decide si PostgreSQL debe usar SSL.
 * Railway lo exige. En Dokploy, dentro del mismo VPS, normalmente no.
 * DATABASE_SSL=true|false fuerza el comportamiento.
 */
export function shouldUseDatabaseSsl(databaseUrl: string): boolean {
  const forcedSsl = process.env.DATABASE_SSL;
  if (forcedSsl === "true") {
    return true;
  }
  if (forcedSsl === "false") {
    return false;
  }

  const normalizedUrl = databaseUrl.toLowerCase();
  if (
    normalizedUrl.includes("sslmode=require") ||
    normalizedUrl.includes("sslmode=verify-ca") ||
    normalizedUrl.includes("sslmode=verify-full")
  ) {
    return true;
  }

  return databaseUrl.includes("railway.app") || databaseUrl.includes("rlwy.net");
}
