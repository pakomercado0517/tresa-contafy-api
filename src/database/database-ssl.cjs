/**
 * Decide si PostgreSQL debe usar SSL.
 * Railway lo exige. En Dokploy, dentro del mismo VPS, normalmente no.
 * DATABASE_SSL=true|false fuerza el comportamiento.
 *
 * @param {string} databaseUrl
 * @returns {boolean}
 */
function shouldUseDatabaseSsl(databaseUrl) {
  const forcedSsl = process.env.DATABASE_SSL;
  if (forcedSsl === "true") {
    return true;
  }
  if (forcedSsl === "false") {
    return false;
  }

  const normalizedUrl = String(databaseUrl || "").toLowerCase();
  if (
    normalizedUrl.includes("sslmode=require") ||
    normalizedUrl.includes("sslmode=verify-ca") ||
    normalizedUrl.includes("sslmode=verify-full")
  ) {
    return true;
  }

  return (
    String(databaseUrl || "").includes("railway.app") ||
    String(databaseUrl || "").includes("rlwy.net")
  );
}

module.exports = { shouldUseDatabaseSsl };
