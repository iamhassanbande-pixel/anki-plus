import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { explain, supabaseRemote } from "./sync-client";

/** Faux client Supabase : enregistre les appels de la chaîne `from().select().gt()…`. */
function fakeClient(result: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const calls: Record<string, unknown[]> = {};
  const chain: Record<string, unknown> = {};
  const record = (name: string) => (...args: unknown[]) => ((calls[name] = args), chain);
  for (const m of ["select", "gt", "order"]) chain[m] = record(m);
  chain.limit = (...args: unknown[]) => ((calls.limit = args), Promise.resolve({ data: result.data ?? [], error: result.error ?? null }));
  const upsert = vi.fn(async (...args: unknown[]) => ((calls.upsert = args), { error: result.error ?? null }));
  const client = { from: (t: string) => ((calls.from = [t]), { ...chain, upsert }) } as unknown as SupabaseClient;
  return { client, calls, upsert };
}

describe("supabaseRemote", () => {
  it("pull : interroge « records » après le curseur, par seq croissant, et convertit les nombres", async () => {
    const { client, calls } = fakeClient({ data: [{ kind: "cards", id: "c1", data: { a: 1 }, deleted: false, client_updated_at: "1760000000000", seq: "42" }] });
    const out = await supabaseRemote(client, "u1").pull(10, 500);
    expect(calls.from).toEqual(["records"]);
    expect(calls.gt).toEqual(["seq", 10]);
    expect(calls.order).toEqual(["seq", { ascending: true }]);
    expect(calls.limit).toEqual([500]);
    expect(out).toEqual([{ kind: "cards", id: "c1", data: { a: 1 }, deleted: false, clientUpdatedAt: 1760000000000, seq: 42 }]);
  });

  it("push : upsert avec l'utilisateur, clé (user_id, kind, id), colonnes en snake_case", async () => {
    const { client, upsert } = fakeClient({});
    await supabaseRemote(client, "u1").push([
      { kind: "notes", id: "n1", data: { x: 1 }, deleted: false, clientUpdatedAt: 5 },
      { kind: "notes", id: "n2", data: null, deleted: true, clientUpdatedAt: 6 },
    ]);
    expect(upsert).toHaveBeenCalledWith(
      [
        { user_id: "u1", kind: "notes", id: "n1", data: { x: 1 }, deleted: false, client_updated_at: 5 },
        { user_id: "u1", kind: "notes", id: "n2", data: null, deleted: true, client_updated_at: 6 },
      ],
      { onConflict: "user_id,kind,id" },
    );
  });

  it("transforme les erreurs Supabase en messages utiles, et marque les erreurs réseau", async () => {
    const missing = fakeClient({ error: { message: 'relation "public.records" does not exist', code: "42P01" } });
    await expect(supabaseRemote(missing.client, "u").pull(0, 10)).rejects.toThrow(/schema\.sql/);
    const net = fakeClient({ error: { message: "TypeError: Failed to fetch" } });
    await expect(supabaseRemote(net.client, "u").push([{ kind: "decks", id: "d", data: {}, deleted: false, clientUpdatedAt: 1 }])).rejects.toMatchObject({ network: true });
  });
});

describe("explain", () => {
  it("traduit les erreurs d'authentification courantes", () => {
    expect(explain({ message: "Invalid login credentials" })).toBe("Email ou mot de passe incorrect.");
    expect(explain({ message: "Email not confirmed" })).toMatch(/pas encore confirmé/);
    expect(explain({ message: "User already registered" })).toMatch(/Se connecter/);
    expect(explain({ message: "new row violates row-level security policy" })).toMatch(/reconnecte-toi/);
    expect(explain({ message: "autre chose" })).toBe("autre chose");
  });
});
