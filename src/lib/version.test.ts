import { describe, expect, it } from "vitest";
import { isNewVersion } from "./version";

describe("isNewVersion", () => {
  it("détecte une version publiée différente", () => {
    expect(isNewVersion("abc123", { id: "def456" })).toBe(true);
  });
  it("rien à signaler si l'identifiant est le même", () => {
    expect(isNewVersion("abc123", { id: "abc123" })).toBe(false);
  });
  it("ignore les réponses invalides et le mode développement (pas d'identifiant local)", () => {
    expect(isNewVersion("abc123", null)).toBe(false);
    expect(isNewVersion("abc123", {})).toBe(false);
    expect(isNewVersion("abc123", { id: "" })).toBe(false);
    expect(isNewVersion("abc123", { id: 42 })).toBe(false);
    expect(isNewVersion("abc123", "texte")).toBe(false);
    expect(isNewVersion(undefined, { id: "def456" })).toBe(false);
  });
});
