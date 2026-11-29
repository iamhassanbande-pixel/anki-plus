import { describe, expect, it } from "vitest";
import { LEECH_LAPSES, type CardRec } from "./db";
import { isLeech, isStruggling, STRUGGLE_LAPSES } from "./session";

const card = (lapses: number) => ({ fsrs: { lapses } }) as unknown as CardRec;

describe("cartes qui résistent", () => {
  it("le conseil arrive bien avant le seuil des cartes rebelles", () => {
    expect(STRUGGLE_LAPSES).toBeLessThan(LEECH_LAPSES);
  });
  it("sous le seuil : rien", () => {
    expect(isStruggling(card(STRUGGLE_LAPSES - 1))).toBe(false);
  });
  it("à partir de 3 oublis : conseil, mais pas encore rebelle", () => {
    expect(isStruggling(card(STRUGGLE_LAPSES))).toBe(true);
    expect(isLeech(card(STRUGGLE_LAPSES))).toBe(false);
  });
  it("une carte rebelle relève de la bannière rouge, pas du conseil", () => {
    expect(isStruggling(card(LEECH_LAPSES))).toBe(false);
    expect(isLeech(card(LEECH_LAPSES))).toBe(true);
  });
});
