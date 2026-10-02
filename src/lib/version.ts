/** Identifiant de la version qui tourne dans cette page (absent en développement). */
export const CURRENT_BUILD = process.env.NEXT_PUBLIC_BUILD_ID;

/** Cet identifiant diffère-t-il de la version publiée ? `remote` est le contenu de /version.json. */
export function isNewVersion(current: string | undefined, remote: unknown): remote is { id: string } {
  if (!current || !remote || typeof remote !== "object") return false;
  const id = (remote as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 && id !== current;
}

/** Lit /version.json sans passer par aucun cache ; null si le réseau ne répond pas. */
export async function fetchPublishedVersion(): Promise<{ id: string } | null> {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.id === "string" ? data : null;
  } catch {
    return null;
  }
}
