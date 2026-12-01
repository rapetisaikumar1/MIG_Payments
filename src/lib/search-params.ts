/** A page's searchParams value: repeated keys (?q=a&q=b) arrive as an array. */
export type SearchParamValue = string | string[] | undefined;

/** The first value of a query parameter, so a repeated key can't crash string handling or a query. */
export function firstParam(value: SearchParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Every listed key reduced to its first value. */
export function firstParams<K extends string>(
  params: Partial<Record<string, SearchParamValue>>,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const result: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value = firstParam(params[key]);
    if (value !== undefined) result[key] = value;
  }
  return result;
}
