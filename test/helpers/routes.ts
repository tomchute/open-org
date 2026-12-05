/** Routes that exist only to run middleware. Anything else on `ALL` or with a wildcard must be added here on purpose. */
export const MIDDLEWARE_ONLY_ROUTES = ["ALL /*", "ALL /static/*"] as const;

/**
 * The route sweeps visit concrete method-and-path routes. A route registered with `app.all(...)` or under a
 * wildcard would drop out of them silently, so each one that is not a known middleware entry is returned (B-16).
 */
export function unlistedWildcardRoutes(routes: { method: string; path: string }[], allowed: readonly string[] = MIDDLEWARE_ONLY_ROUTES): string[] {
  const found = new Set<string>();
  for (const r of routes) {
    if (r.method !== "ALL" && !r.path.includes("*")) continue;
    const label = `${r.method} ${r.path}`;
    if (!allowed.includes(label)) found.add(label);
  }
  return [...found];
}
