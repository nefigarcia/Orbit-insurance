// Resolves a MySQL connection URL from the environment without ever echoing it.
// Shared by the runtime Prisma client (lib/db.ts) and the CLI wrapper (scripts/with-db-env.mjs).
//
// Supports either:
//   DATABASE_URL=mysql://user:password@host:3306/dbname
// or separate values:
//   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME (+ optional DB_URL_PARAMS)
//
// Credentials containing reserved characters (e.g. "@", ":", "/", "#") are percent-encoded so
// Prisma parses them correctly. Already-encoded sequences such as "%40" are preserved.

export class DatabaseUrlError extends Error {
  constructor(message) {
    // Messages never include the URL or any credential.
    super(message);
    this.name = "DatabaseUrlError";
  }
}

function safeDecode(part) {
  if (!/%[0-9A-Fa-f]{2}/.test(part)) return part;
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function encodeCredential(part) {
  return encodeURIComponent(safeDecode(part));
}

/**
 * Percent-encodes the user and password portions of a mysql:// URL.
 * The host/port/database portion never contains "@", so the LAST "@" separates credentials.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeMysqlUrl(raw) {
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new DatabaseUrlError("Database URL is empty.");
  }
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  const match = /^(mysql|mariadb):\/\/(.*)$/i.exec(value);
  if (!match) {
    throw new DatabaseUrlError("Database URL must start with mysql://");
  }
  const rest = match[2];
  const at = rest.lastIndexOf("@");
  if (at === -1) return `mysql://${rest}`;

  const userinfo = rest.slice(0, at);
  const hostPart = rest.slice(at + 1);
  if (!hostPart || hostPart.startsWith("/")) {
    throw new DatabaseUrlError("Database URL is missing a host.");
  }
  const colon = userinfo.indexOf(":");
  const user = colon === -1 ? userinfo : userinfo.slice(0, colon);
  const password = colon === -1 ? undefined : userinfo.slice(colon + 1);
  const creds =
    password === undefined
      ? encodeCredential(user)
      : `${encodeCredential(user)}:${encodeCredential(password)}`;
  return `mysql://${creds}@${hostPart}`;
}

/**
 * Builds a URL from DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME.
 * @param {Record<string, string | undefined>} env
 * @param {string} prefix
 */
export function assembleMysqlUrl(env, prefix = "DB_") {
  const host = env[`${prefix}HOST`];
  const user = env[`${prefix}USER`];
  const name = env[`${prefix}NAME`];
  if (!host || !user || !name) return null;
  const port = env[`${prefix}PORT`] || "3306";
  const password = env[`${prefix}PASSWORD`];
  const params = env[`${prefix}URL_PARAMS`];
  const creds =
    password === undefined || password === ""
      ? encodeURIComponent(user)
      : `${encodeURIComponent(user)}:${encodeURIComponent(password)}`;
  const query = params ? `?${params.replace(/^\?/, "")}` : "";
  return `mysql://${creds}@${host}:${port}/${encodeURIComponent(name)}${query}`;
}

/**
 * Returns the normalized primary connection URL.
 * @param {Record<string, string | undefined>} env
 */
export function resolveDatabaseUrl(env) {
  if (env.DATABASE_URL && env.DATABASE_URL.trim() !== "") {
    return normalizeMysqlUrl(env.DATABASE_URL);
  }
  const assembled = assembleMysqlUrl(env, "DB_");
  if (assembled) return assembled;
  throw new DatabaseUrlError(
    "No database configured. Set DATABASE_URL or DB_HOST/DB_USER/DB_PASSWORD/DB_NAME."
  );
}

/**
 * Returns the normalized isolated test-database URL.
 * @param {Record<string, string | undefined>} env
 */
export function resolveTestDatabaseUrl(env) {
  if (env.TEST_DATABASE_URL && env.TEST_DATABASE_URL.trim() !== "") {
    return normalizeMysqlUrl(env.TEST_DATABASE_URL);
  }
  const assembled = assembleMysqlUrl(env, "TEST_DB_");
  if (assembled) return assembled;
  throw new DatabaseUrlError(
    "No test database configured. Set TEST_DATABASE_URL (or TEST_DB_HOST/TEST_DB_USER/TEST_DB_PASSWORD/TEST_DB_NAME)."
  );
}

/**
 * Identity of a database (host, port, schema) for safety comparisons. Never includes credentials.
 * @param {string} url normalized URL
 */
export function databaseIdentity(url) {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}:${u.port || "3306"}/${decodeURIComponent(u.pathname.replace(/^\//, ""))}`;
  } catch {
    throw new DatabaseUrlError("Database URL could not be parsed.");
  }
}
