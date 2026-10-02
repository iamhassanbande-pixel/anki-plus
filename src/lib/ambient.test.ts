import { describe, expect, it } from "vitest";
import { buildRain, RAIN_SECONDS, seededRandom, volumeToGain } from "./ambient";
import { startAmbient, stopAmbient, primeAmbient, resumeAmbient, setAmbientVolume } from "./ambient";

const RATE = 8000; // taux bas : le test reste rapide

describe("pluie douce", () => {
  const rain = buildRain(seededRandom(1), RATE);

  it("dure la durée prévue et reste dans [-1 ; 1]", () => {
    expect(rain.length).toBe(RATE * RAIN_SECONDS);
    let peak = 0;
    for (const x of rain) {
      expect(Number.isFinite(x)).toBe(true);
      peak = Math.max(peak, Math.abs(x));
    }
    expect(peak).toBeLessThanOrEqual(0.91);
    expect(peak).toBeGreaterThan(0.5);
  });

  it("est reproductible : même graine, même son", () => {
    const again = buildRain(seededRandom(1), RATE);
    expect(again[1234]).toBe(rain[1234]);
    expect(buildRain(seededRandom(2), RATE)[1234]).not.toBe(rain[1234]);
  });

  it("boucle sans coupure : le saut fin → début ressemble à un saut ordinaire", () => {
    let sum = 0;
    for (let i = 1; i < rain.length; i++) sum += Math.abs(rain[i] - rain[i - 1]);
    const typical = sum / (rain.length - 1);
    expect(Math.abs(rain[0] - rain[rain.length - 1])).toBeLessThan(typical * 8);
  });

  it("garde un niveau régulier (pas de trou ni de pic autour de la boucle)", () => {
    const rms = (from: number, to: number) => {
      let s = 0;
      for (let i = from; i < to; i++) s += rain[i] ** 2;
      return Math.sqrt(s / (to - from));
    };
    const middle = rms(RATE * 6, RATE * 8);
    const start = rms(0, RATE);
    const end = rms(rain.length - RATE, rain.length);
    expect(start / middle).toBeGreaterThan(0.6);
    expect(start / middle).toBeLessThan(1.6);
    expect(end / middle).toBeGreaterThan(0.6);
    expect(end / middle).toBeLessThan(1.6);
  });

  it("le volume est borné et discret", () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(1)).toBeLessThanOrEqual(0.5);
    expect(volumeToGain(2)).toBe(volumeToGain(1));
    expect(volumeToGain(0.5)).toBeLessThan(volumeToGain(0.8));
  });

  it("sans moteur audio (test, serveur), les commandes ne font rien et ne plantent pas", () => {
    expect(() => {
      primeAmbient();
      startAmbient(0.4);
      resumeAmbient();
      setAmbientVolume(0.2);
      stopAmbient();
    }).not.toThrow();
  });
});
