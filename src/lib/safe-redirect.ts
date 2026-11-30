// Edge-safe (used by middleware): no Node or database imports.

const PROBE_ORIGIN = "http://mig.invalid";

/**
 * Returns `value` when it is a same-origin path to send the browser to after sign-in,
 * otherwise "/". A plain startsWith("/") check is not enough: browsers treat "\" like "/"
 * and drop tabs/newlines, so "/\evil.com" and "/<TAB>/evil.com" both resolve to
 * "//evil.com" (another site). The value is resolved the way the browser would and must
 * stay on the same origin.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  // Backslashes and control characters never appear in our own paths.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return "/";
  try {
    const url = new URL(value, PROBE_ORIGIN);
    if (url.origin !== PROBE_ORIGIN) return "/";
  } catch {
    return "/";
  }
  return value;
}
