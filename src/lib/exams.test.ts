import { describe, expect, it } from "vitest";
import type { Deck } from "./db";
import { daysToExam, effectiveExams, examActive, examCountdown, examUrgency, EXAM_WINDOW_DAYS, nextExam, parseExamDate, startOfDayMs, toExamDate } from "./exams";

const NOW = new Date(2026, 9, 5, 7, 0).getTime(); // 5 octobre 2026, 7 h
const day = (n: number) => toExamDate(startOfDayMs(NOW) + n * 86_400_000 + 3_600_000);
const deck = (id: string, name: string, examDate?: string): Deck => ({ id, name, createdAt: new Date(2026, 0, 1), examDate });

describe("parseExamDate / toExamDate", () => {
  it("lit AAAA-MM-JJ en heure locale et refuse les dates invalides", () => {
    expect(parseExamDate("2026-10-12")).toBe(new Date(2026, 9, 12).getTime());
    expect(parseExamDate("2026-02-30")).toBeNull();
    expect(parseExamDate("12/10/2026")).toBeNull();
    expect(parseExamDate(undefined)).toBeNull();
    expect(toExamDate(new Date(2026, 9, 12).getTime())).toBe("2026-10-12");
  });
});

describe("compte à rebours et urgence", () => {
  const at = (n: number) => parseExamDate(day(n))!;
  it("jours restants et libellés", () => {
    expect(daysToExam(at(0), NOW)).toBe(0);
    expect(daysToExam(at(12), NOW)).toBe(12);
    expect(examCountdown(at(0), NOW)).toBe("Aujourd’hui");
    expect(examCountdown(at(1), NOW)).toBe("Demain");
    expect(examCountdown(at(12), NOW)).toBe("J-12");
  });
  it("l'urgence croît jusqu'au jour J et reste nulle hors fenêtre", () => {
    expect(examUrgency(at(EXAM_WINDOW_DAYS + 5), NOW)).toBe(0);
    expect(examUrgency(at(EXAM_WINDOW_DAYS), NOW)).toBe(0);
    expect(examUrgency(at(20), NOW)).toBeGreaterThan(examUrgency(at(30), NOW));
    expect(examUrgency(at(0), NOW)).toBe(1);
    expect(examUrgency(at(-1), NOW)).toBe(0);
  });
  it("examActive : seulement dans la fenêtre", () => {
    expect(examActive(at(10), NOW)).toBe(true);
    expect(examActive(at(100), NOW)).toBe(false);
    expect(examActive(at(-2), NOW)).toBe(false);
    expect(examActive(undefined, NOW)).toBe(false);
  });
});

describe("effectiveExams", () => {
  const decks = [
    deck("1", "École", day(30)),
    deck("2", "École::Maths", day(10)),
    deck("3", "École::Maths::Ch1"),
    deck("4", "École::PC"),
    deck("5", "École::Anglais", day(-3)), // passé : ignoré, retombe sur le parent
    deck("6", "Perso"),
  ];
  const ex = effectiveExams(decks, NOW);

  it("un sous-dossier hérite de la date du plus proche parent, la sienne l'emporte", () => {
    expect(ex.get("2")).toMatchObject({ from: "École::Maths" });
    expect(ex.get("3")).toMatchObject({ from: "École::Maths" });
    expect(ex.get("3")!.at).toBe(parseExamDate(day(10)));
    expect(ex.get("4")).toMatchObject({ from: "École" });
    expect(ex.get("1")!.at).toBe(parseExamDate(day(30)));
  });
  it("ignore les examens passés et les dossiers sans date", () => {
    expect(ex.get("5")).toMatchObject({ from: "École" });
    expect(ex.has("6")).toBe(false);
  });
  it("nextExam : le plus proche, jamais un examen passé", () => {
    expect(nextExam(decks, NOW)).toEqual({ name: "École::Maths", at: parseExamDate(day(10)) });
    expect(nextExam([deck("x", "A", day(-1))], NOW)).toBeNull();
  });
});

describe("plafond de la part d'examen", () => {
  it("30 % loin de l'examen, 60 % la veille", async () => {
    const { examShareCap } = await import("./exams");
    expect(examShareCap(0)).toBeCloseTo(0.3);
    expect(examShareCap(1)).toBeCloseTo(0.6);
    expect(examShareCap(0.5)).toBeCloseTo(0.45);
  });
});
