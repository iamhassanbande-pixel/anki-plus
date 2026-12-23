// Serveur de synchronisation d'Anki+ (Cloudflare Worker + base D1). Sert aussi le site statique.
//
//   POST /api/login    { email, password }     → cookie de session
//   POST /api/logout
//   GET  /api/records?after=&limit=            → { records, more }
//   POST /api/records  { rows }                → la version la plus récente de chaque enregistrement gagne
//
// Un seul utilisateur : son email et son mot de passe sont les secrets `APP_EMAIL` et `APP_PASSWORD` du Worker
// (jamais dans le code).

// Types minimaux de Cloudflare (évite une dépendance juste pour eux).
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
}
export interface D1 {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown>;
}
export interface Env {
  DB: D1;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_EMAIL?: string;
  APP_PASSWORD?: string;
  /** Adresse officielle : les adresses *.workers.dev y renvoient. */
  CANONICAL_HOST?: string;
}

const KINDS = new Set(["decks", "notes", "cards", "reviews", "images", "settings"]);
const COOKIE = "anki_session";
const SESSION_SECONDS = 400 * 86_400; // le maximum accepté par les navigateurs ; renouvelé à chaque synchro
const MAX_LIMIT = 1000;
const MAX_ROWS = 1000;
/** Réponse de lecture : au-delà, la suite part dans une autre requête (les images sont lourdes). */
const PULL_BYTES = 4_000_000;
/** D1 refuse une valeur de plus de 2 Mo : les envois sont découpés en paquets plus petits. */
const GROUP_BYTES = 1_000_000;
const ROW_BYTES = 1_900_000;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
const fail = (status: number, error: string) => json({ error }, status);

// ---------- session ----------

const encoder = new TextEncoder();

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparaison en temps constant de deux chaînes de même longueur (empreintes). */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Jeton « expiration.signature ». La signature dépend du mot de passe : le changer déconnecte tous les appareils. */
async function sessionCookie(password: string): Promise<string> {
  const expires = Date.now() + SESSION_SECONDS * 1000;
  return cookie(`${expires}.${await hmac(password, `session:${expires}`)}`, SESSION_SECONDS);
}

const cookie = (value: string, maxAge: number) => `${COOKIE}=${value}; Path=/api; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

async function signedIn(request: Request, password: string): Promise<boolean> {
  const value = request.headers.get("Cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  const [expires, sig] = value?.split(".") ?? [];
  if (!sig || !(Number(expires) > Date.now())) return false;
  return same(sig, await hmac(password, `session:${expires}`));
}

// ---------- lecture ----------

interface Row {
  kind: string;
  id: string;
  data: string | null;
  deleted: number;
  client_updated_at: number;
  seq: number;
  available: number;
}

const PULL_SQL = `
SELECT kind, id, data, deleted, client_updated_at, seq, available FROM (
  SELECT *, SUM(size) OVER (ORDER BY seq) AS total, COUNT(*) OVER () AS available FROM (
    SELECT kind, id, data, deleted, client_updated_at, seq, IFNULL(LENGTH(CAST(data AS BLOB)), 0) + 200 AS size
    FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2
  )
) WHERE total - size < ?3 ORDER BY seq`;

async function pull(url: URL, env: Env): Promise<string> {
  const after = Math.max(0, Math.floor(Number(url.searchParams.get("after")) || 0));
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || MAX_LIMIT)));
  const { results } = await env.DB.prepare(PULL_SQL).bind(after, limit, PULL_BYTES).all<Row>();
  // `data` est déjà du JSON : recopié tel quel, sans le relire (le temps de calcul d'un Worker est compté).
  const records = results.map(
    (r) =>
      `{"kind":${JSON.stringify(r.kind)},"id":${JSON.stringify(r.id)},"data":${r.data ?? "null"},"deleted":${r.deleted ? "true" : "false"},"clientUpdatedAt":${r.client_updated_at},"seq":${r.seq}}`,
  );
  const more = results.length > 0 && results.length < results[0].available;
  return `{"records":[${records.join(",")}],"more":${more}}`;
}

// ---------- écriture ----------

// Un paquet d'enregistrements = une seule instruction. Le plus grand `seq` est lu avant les insertions.
// En cas de conflit, une version plus ancienne que celle du serveur est ignorée.
const PUSH_SQL = `
INSERT INTO records (kind, id, data, deleted, client_updated_at, seq, updated_at)
SELECT json_extract(value, '$.kind'), json_extract(value, '$.id'), json_extract(value, '$.data'),
       json_extract(value, '$.deleted'), json_extract(value, '$.clientUpdatedAt'),
       (SELECT IFNULL(MAX(seq), 0) FROM records) + key + 1, ?2
FROM json_each(?1) WHERE true
ON CONFLICT (kind, id) DO UPDATE SET
  data = excluded.data, deleted = excluded.deleted, client_updated_at = excluded.client_updated_at,
  seq = excluded.seq, updated_at = excluded.updated_at
WHERE excluded.client_updated_at >= records.client_updated_at`;

function validRow(r: unknown): boolean {
  const row = r as { kind?: unknown; id?: unknown; data?: unknown; deleted?: unknown; clientUpdatedAt?: unknown } | null;
  return (
    !!row &&
    typeof row.kind === "string" &&
    KINDS.has(row.kind) &&
    typeof row.id === "string" &&
    row.id.length > 0 &&
    typeof row.deleted === "boolean" &&
    Number.isSafeInteger(row.clientUpdatedAt) &&
    typeof row.data === "object"
  );
}

async function push(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { rows?: unknown } | null;
  const rows = body?.rows;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS || !rows.every(validRow)) return fail(400, "Envoi invalide.");

  const groups: string[][] = [];
  let size = 0;
  for (const row of rows) {
    const text = JSON.stringify(row);
    const bytes = encoder.encode(text).length;
    if (bytes > ROW_BYTES) return fail(413, "Un élément est trop gros pour être synchronisé (image de plus de 2 Mo).");
    if (!groups.length || size + bytes > GROUP_BYTES) {
      groups.push([]);
      size = 0;
    }
    groups[groups.length - 1].push(text);
    size += bytes;
  }

  const now = new Date().toISOString();
  // `batch` est une transaction : tout passe, ou rien.
  if (groups.length) await env.DB.batch(groups.map((g) => env.DB.prepare(PUSH_SQL).bind(`[${g.join(",")}]`, now)));
  return json({ ok: true });
}

// ---------- routage ----------

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const password = env.APP_PASSWORD;
  // Le type « application/json » interdit à un autre site de déclencher un envoi depuis le navigateur.
  if (request.method === "POST" && !request.headers.get("Content-Type")?.startsWith("application/json")) return fail(415, "Format non accepté.");

  if (url.pathname === "/api/logout" && request.method === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
  const email = env.APP_EMAIL?.trim().toLowerCase();
  if (!password || !email) return fail(503, "login-not-set");

  if (url.pathname === "/api/login" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
    const givenEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const given = typeof body?.password === "string" ? body.password : "";
    // Les deux sont toujours comparés : la réponse ne dit pas lequel est faux.
    const emailOk = same(await hmac(password, givenEmail), await hmac(password, email));
    const passwordOk = same(await hmac(password, given), await hmac(password, password));
    if (!emailOk || !passwordOk) return fail(401, "Email ou mot de passe incorrect.");
    return json({ ok: true }, 200, { "Set-Cookie": await sessionCookie(password) });
  }

  if (url.pathname !== "/api/records") return fail(404, "Inconnu.");
  if (!(await signedIn(request, password))) return fail(401, "Session expirée.");
  if (request.method === "GET") return json(await pull(url, env), 200, { "Set-Cookie": await sessionCookie(password) });
  if (request.method === "POST") return push(request, env);
  return fail(405, "Méthode non acceptée.");
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // 302 (et non 301) : le navigateur ne le retient pas, on peut revenir en arrière.
    if (env.CANONICAL_HOST && url.hostname.endsWith(".workers.dev")) {
      return Response.redirect(`https://${env.CANONICAL_HOST}${url.pathname}${url.search}`, 302);
    }
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, url);
    } catch (e) {
      console.error(e);
      return fail(500, "Erreur du serveur de synchronisation.");
    }
  },
};

export default worker;
