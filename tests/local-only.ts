// Tests truncate tables and write/delete storage objects, so they must never reach a
// hosted database or Supabase project, even if production values from .env were
// exported into the shell.
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "host.docker.internal"]);

export function isLocalUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return LOCAL_HOSTS.has(new URL(value).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function assertLocalTestDatabase(url: string): void {
  if (!isLocalUrl(url)) {
    throw new Error("Refusing to run tests: the test database is not on localhost. Point DATABASE_URL_TEST at a disposable local database.");
  }
}
