import { describe, expect, it } from "vitest";
import { CHIME } from "./ambient";
import { milestoneFor, STREAK_MILESTONES } from "./streak";

describe("carillon", () => {
  it("notes montantes, jouées l'une après l'autre", () => {
    for (let i = 1; i < CHIME.length; i++) {
      expect(CHIME[i].hz).toBeGreaterThan(CHIME[i - 1].hz);
      expect(CHIME[i].at).toBeGreaterThan(CHIME[i - 1].at);
    }
  });
  it("commence tout de suite et reste bref (moins d'une demi-seconde entre la première et la dernière note)", () => {
    expect(CHIME[0].at).toBe(0);
    expect(CHIME[CHIME.length - 1].at).toBeLessThan(0.5);
  });
});

describe("paliers de série", () => {
  it("fête exactement 7, 30 et 100 jours", () => {
    expect(milestoneFor(7)).toBe(7);
    expect(milestoneFor(30)).toBe(30);
    expect(milestoneFor(100)).toBe(100);
  });
  it("rien entre deux paliers, ni à 0", () => {
    for (const n of [0, 1, 6, 8, 29, 31, 99]) expect(milestoneFor(n)).toBeNull();
  });
  it("paliers croissants", () => {
    const m = [...STREAK_MILESTONES];
    expect([...m].sort((a, b) => a - b)).toEqual(m);
  });
});
