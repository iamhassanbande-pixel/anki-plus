import { describe, expect, it, vi } from "vitest";
import { Rating } from "ts-fsrs";
import { SWIPE_THRESHOLD, swipeState } from "./gestures";
import { haptic } from "./haptics";

describe("swipeState", () => {
  it("rien sous la zone morte, pas de note avant le seuil", () => {
    expect(swipeState(4, -3, true)).toMatchObject({ grade: null, progress: 0 });
    const s = swipeState(-45, 5, true);
    expect(s.grade).toBeNull();
    expect(s.progress).toBeCloseTo(0.5);
  });

  it("une note par direction une fois le seuil atteint", () => {
    expect(swipeState(-SWIPE_THRESHOLD, 10, true).grade).toBe(Rating.Again);
    expect(swipeState(SWIPE_THRESHOLD + 20, -10, true).grade).toBe(Rating.Good);
    expect(swipeState(5, -SWIPE_THRESHOLD, true).grade).toBe(Rating.Easy);
    expect(swipeState(-5, SWIPE_THRESHOLD, true).grade).toBe(Rating.Hard);
  });

  it("l'axe dominant l'emporte", () => {
    expect(swipeState(-100, 60, true).grade).toBe(Rating.Again);
    expect(swipeState(60, -120, true).grade).toBe(Rating.Easy);
  });

  it("sans glissement vertical (page qui défile), seuls ← et → notent et le déplacement vertical est ignoré", () => {
    const s = swipeState(30, -200, false);
    expect(s.dy).toBe(0);
    expect(s.grade).toBeNull();
    expect(swipeState(120, -200, false).grade).toBe(Rating.Good);
  });

  it("la progression est plafonnée à 1", () => {
    expect(swipeState(-500, 0, true).progress).toBe(1);
  });
});

describe("haptic", () => {
  it("fait vibrer quand c'est supporté et activé, jamais sinon", () => {
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { vibrate });
    haptic("good");
    expect(vibrate).toHaveBeenCalledWith(18);
    haptic("bad");
    expect(vibrate).toHaveBeenLastCalledWith([26, 40, 26]);
    haptic("tap", false);
    expect(vibrate).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("ne plante jamais, même si l'API lève une erreur", () => {
    vi.stubGlobal("navigator", {
      vibrate: () => {
        throw new Error("refusé");
      },
    });
    expect(() => haptic("tick")).not.toThrow();
    vi.unstubAllGlobals();
  });
});
