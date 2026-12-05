/** 32 random bytes, hex-encoded. Anything else is not a share token this app issued. */
const TOKEN = /^[0-9a-f]{64}$/i;

export type SharedAccess = { kind: "token"; token: string } | { kind: "invalid" };

/**
 * GitHub Pages serves the PWA from /wishlist/. Keep that directory and drop
 * every other query param so the link carries only the bearer token.
 */
export function buildShareUrl(token: string, href: string): string {
  const current = new URL(href);
  const next = new URL(appDirectory(current.pathname), current.origin);
  next.searchParams.set("shared", token);
  return next.toString();
}

export function sharedAccessFromSearch(search: string): SharedAccess | null {
  const raw = new URLSearchParams(search).get("shared");
  if (raw == null || raw.trim() === "") return null;
  if (!TOKEN.test(raw.trim())) return { kind: "invalid" };
  return { kind: "token", token: raw.trim().toLowerCase() };
}

function appDirectory(pathname: string): string {
  if (pathname.endsWith("/")) return pathname;
  const last = pathname.split("/").pop() ?? "";
  if (last.includes(".")) return pathname.replace(/[^/]*$/, "");
  return `${pathname}/`;
}
