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

export type VersionState = "dev" | "unknown" | "up-to-date" | "outdated";

/** Où en est la version ouverte par rapport à celle en ligne ? `remote` : null si le réseau ne répond pas. */
export function versionState(current: string | undefined, remote: { id: string } | null): VersionState {
  if (!current) return "dev";
  if (!remote) return "unknown";
  return isNewVersion(current, remote) ? "outdated" : "up-to-date";
}

/**
 * Remplace la copie de l'app gardée sur l'appareil par la version en ligne : retire le service worker, vide les
 * copies hors-ligne puis recharge. Les cartes et réglages (IndexedDB, localStorage) ne sont pas touchés ; le mode
 * hors-ligne se reconstruit tout seul au rechargement, ce qui demande du réseau.
 */
export async function forceRefresh(): Promise<void> {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {}
  try {
    if (typeof caches !== "undefined") await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } catch {}
  // Paramètre unique : contourne aussi le cache HTTP du navigateur pour la page elle-même.
  const url = new URL(location.href);
  url.searchParams.set("maj", Date.now().toString(36));
  location.replace(url.toString());
}
