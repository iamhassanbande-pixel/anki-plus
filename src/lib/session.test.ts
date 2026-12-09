import { describe, expect, it } from "vitest";
import { createEmptyCard, Rating, State } from "ts-fsrs";
import type { CardRec, Note } from "./db";
import { fuzzRange } from "./scheduler";
import { medianCardMs, pickDaily, pickFocus, planStats, resumeAfterUndo, subjectOf, weakness, type Cand, type DailyState, type FocusState } from "./session";

const NOW = new Date("2026-10-05T07:00:00");
const DAY = 86_400_000;
let nextId = 1;
const sid = (n: number) => `id-${n}`;

function review(opts: { deck?: string; stabilityDays?: number; agoDays?: number; difficulty?: number; lapses?: number; lastRating?: number; noteId?: string; ord?: number }): Cand {
  const n = nextId++;
  const id = sid(n);
  const noteId = opts.noteId ?? id;
  const agoDays = opts.agoDays ?? 10;
  const fsrs = {
    ...createEmptyCard(NOW),
    state: State.Review,
    reps: 5,
    lapses: opts.lapses ?? 0,
    stability: opts.stabilityDays ?? 10,
    difficulty: opts.difficulty ?? 5,
    last_review: new Date(NOW.getTime() - agoDays * DAY),
    due: new Date(NOW.getTime() - 1000),
  };
  const deckName = opts.deck ?? "École::Maths::Ch1";
  const note = { id: noteId, deckId: "d1", type: "basic", front: "q", back: "a", tags: [], mathematica: false, createdAt: new Date(2026, 0, n) } as unknown as Note;
  const card = { id, noteId, deckId: "d1", ord: opts.ord ?? 0, createdAt: note.createdAt, due: fsrs.due, fsrs, lastRating: opts.lastRating } as unknown as CardRec;
  return { card, note, deckName, subject: subjectOf(deckName, 0) };
}

function fresh(deck: string, n = 1): Cand {
  const c = review({ deck });
  c.card.fsrs = createEmptyCard(NOW);
  c.card.due = c.card.fsrs.due;
  c.note.createdAt = new Date(2026, 0, n);
  return c;
}

const daily = (over: Partial<DailyState> = {}): DailyState => ({
  now: NOW.getTime(),
  endsAt: NOW.getTime() + 20 * 60_000,
  elapsedFrac: 0.5,
  newQuota: 0,
  newShown: 0,
  buried: new Set(),
  recentSubjects: [],
  introduced: new Map(),
  ...over,
});

describe("pickDaily", () => {
  it("sert d'abord la carte la plus en danger (rétrievabilité la plus basse)", () => {
    const solid = review({ agoDays: 2, stabilityDays: 30 });
    const forgotten = review({ agoDays: 60, stabilityDays: 5, deck: "École::Maths::Ch1" });
    expect(pickDaily([solid, forgotten], daily())).toBe(forgotten);
  });

  it("alterne les matières parmi les cartes urgentes", () => {
    const m1 = review({ deck: "École::Maths::Ch1", agoDays: 90 });
    const m2 = review({ deck: "École::Maths::Ch2", agoDays: 80 });
    const pc = review({ deck: "École::PC::Ch1", agoDays: 40 });
    // Deux cartes de Maths viennent d'être faites : on passe à PC même si Maths est plus urgent.
    const pick = pickDaily([m1, m2, pc], daily({ recentSubjects: ["École::Maths", "École::Maths"] }));
    expect(pick).toBe(pc);
  });

  it("écarte les cartes sœurs d'une note déjà vue", () => {
    const a = review({ noteId: "n99", ord: 1, agoDays: 100 });
    const other = review({ agoDays: 5 });
    expect(pickDaily([a, other], daily({ buried: new Set(["n99"]) }))).toBe(other);
  });

  it("sert les cartes en apprentissage dues avant tout", () => {
    const learn = review({ agoDays: 0 });
    learn.card.fsrs.state = State.Relearning;
    learn.card.due = new Date(NOW.getTime() - 60_000);
    const urgent = review({ agoDays: 200, stabilityDays: 2 });
    expect(pickDaily([urgent, learn], daily())).toBe(learn);
  });

  it("anticipe une carte en apprentissage seulement si le chrono n'est pas fini", () => {
    const learn = review({});
    learn.card.fsrs.state = State.Learning;
    learn.card.due = new Date(NOW.getTime() + 10 * 60_000);
    expect(pickDaily([learn], daily())).toBe(learn);
    expect(pickDaily([learn], daily({ endsAt: NOW.getTime() + 5 * 60_000 }))).toBeNull();
  });

  it("rythme les nouvelles cartes sur la session et les répartit entre matières", () => {
    const rev = [review({ agoDays: 30 }), review({ agoDays: 31 })];
    const m = fresh("École::Maths::Ch1");
    const p = fresh("École::PC::Ch1");
    const pool = [...rev, m, p];
    // Début de session, quota 10 : une nouvelle est déjà attendue, pas dix.
    expect(pickDaily(pool, daily({ newQuota: 10, elapsedFrac: 0 }))?.card.fsrs.state).toBe(State.New);
    expect(pickDaily(pool, daily({ newQuota: 10, newShown: 1, elapsedFrac: 0 }))?.card.fsrs.state).toBe(State.Review);
    // Maths a déjà eu une nouvelle aujourd'hui : on prend PC.
    expect(pickDaily(pool, daily({ newQuota: 10, elapsedFrac: 0, introduced: new Map([["École::Maths", 1]]) }))).toBe(p);
  });

  it("introduit les nouvelles dans l'ordre des chapitres", () => {
    const ch2 = fresh("École::Maths::Ch2", 1);
    const ch10 = fresh("École::Maths::Ch10", 1);
    const ch1 = fresh("École::Maths::Ch1", 5);
    expect(pickDaily([ch10, ch2, ch1], daily({ newQuota: 3, elapsedFrac: 0.5 }))).toBe(ch1);
  });

  it("n'introduit rien sans quota, et remplit le temps quand il n'y a plus de révisions", () => {
    const f = fresh("École::Maths::Ch1");
    expect(pickDaily([f], daily({ newQuota: 0 }))).toBeNull();
    expect(pickDaily([f], daily({ newQuota: 5, elapsedFrac: 0.9 }))).toBe(f);
  });
});

describe("planStats", () => {
  it("suspend les nouvelles cartes quand le retard dépasse la capacité", () => {
    const cards = Array.from({ length: 100 }, () => review({}).card);
    const plan = planStats(cards, { now: NOW, newDoneToday: 0, newPerDay: 10, remainingMs: 20 * 60_000, avgMs: 20_000 });
    expect(plan.capacity).toBe(60);
    expect(plan.newSuspended).toBe(true);
    expect(plan.newToday).toBe(0);
  });
  it("laisse le quota restant sinon", () => {
    const cards = [review({}).card, ...Array.from({ length: 20 }, () => fresh("a").card)];
    const plan = planStats(cards, { now: NOW, newDoneToday: 4, newPerDay: 10, remainingMs: 20 * 60_000, avgMs: 20_000 });
    expect(plan).toMatchObject({ dueReviews: 1, newSuspended: false, newToday: 6 });
  });
  it("médiane bornée des durées", () => {
    expect(medianCardMs([])).toBe(20_000);
    expect(medianCardMs(Array(12).fill(10_000))).toBe(10_000);
    expect(medianCardMs([...Array(11).fill(10_000), 3_600_000])).toBe(10_000);
  });
});

describe("weakness", () => {
  it("classe une carte ratée au-dessus d'une carte solide, et ignore les nouvelles", () => {
    const shaky = review({ difficulty: 9, lapses: 3, lastRating: Rating.Again, agoDays: 20, stabilityDays: 4 });
    const solid = review({ difficulty: 2, lapses: 0, lastRating: Rating.Easy, agoDays: 1, stabilityDays: 60 });
    expect(weakness(shaky.card, NOW)).toBeGreaterThan(0.6);
    expect(weakness(solid.card, NOW)).toBeLessThan(0.15);
    expect(weakness(fresh("a").card, NOW)).toBe(0);
  });
});

describe("pickFocus", () => {
  function rngFrom(seed: number) {
    let s = seed;
    return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  }
  const state = (over: Partial<FocusState> = {}): FocusState => ({ now: NOW.getTime(), ratio: 0.8, seen: new Set(), buried: new Set(), recentIds: [], ...over });

  it("tire surtout des points faibles (≈ 80 %)", () => {
    const weak = Array.from({ length: 10 }, () => review({ difficulty: 9, lapses: 3, lastRating: Rating.Again, agoDays: 30, stabilityDays: 3 }));
    const strong = Array.from({ length: 90 }, () => review({ difficulty: 2, lastRating: Rating.Easy, agoDays: 1, stabilityDays: 200 }));
    const pool = [...weak, ...strong];
    const rng = rngFrom(42);
    const weakIds = new Set(weak.map((c) => c.card.id));
    let hits = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const pick = pickFocus(pool, state(), rng)!;
      if (weakIds.has(pick.card.id)) hits++;
    }
    // Les 10 % de cartes faibles reçoivent bien plus de 80 % des tirages.
    expect(hits / N).toBeGreaterThan(0.78);
  });

  it("ne répète pas une carte dans un tour, évite les sœurs, puis recommence", () => {
    const a = review({ noteId: "n1", ord: 0 });
    const b = review({ noteId: "n1", ord: 1 });
    const c = review({});
    const st = state();
    const first = pickFocus([a, b, c], st, rngFrom(1))!;
    st.seen.add(first.card.id);
    st.buried.add(first.note.id);
    const second = pickFocus([a, b, c], st, rngFrom(2))!;
    expect(second.card.id).not.toBe(first.card.id);
    if (first.note.id === "n1") expect(second).toBe(c);
  });

  it("fonctionne sur un dossier de cartes jamais vues", () => {
    const pool = [fresh("a"), fresh("a", 2)];
    expect(pickFocus(pool, state(), rngFrom(3))).not.toBeNull();
  });
});

describe("fuzzRange", () => {
  it("pas de fuzz sous 2,5 jours, plage croissante au-delà", () => {
    expect(fuzzRange(1)).toEqual([1, 1]);
    expect(fuzzRange(10)).toEqual([8, 12]);
    const [lo, hi] = fuzzRange(100);
    expect(lo).toBeLessThan(100);
    expect(hi).toBeGreaterThan(100);
  });
});

describe("examen à venir", () => {
  const examIn = (n: number) => new Date(2026, 9, 5 + n).getTime();
  const futureDue = (c: Cand, days = 3) => {
    c.card.due = new Date(NOW.getTime() + days * DAY);
    c.card.fsrs.due = c.card.due;
    return c;
  };

  it("rappelle une carte pas encore due mais fragile le jour J, pas une carte solide", () => {
    const fragile = futureDue(review({ stabilityDays: 4, agoDays: 2 }));
    const solid = futureDue(review({ stabilityDays: 80, agoDays: 1 }));
    fragile.examAt = solid.examAt = examIn(5);
    expect(pickDaily([solid, fragile], daily())).toBe(fragile);
    expect(pickDaily([solid], daily())).toBeNull();
  });

  it("sans examen, ou examen hors fenêtre, une carte non due n'est pas proposée", () => {
    const fragile = futureDue(review({ stabilityDays: 4, agoDays: 2 }));
    expect(pickDaily([fragile], daily())).toBeNull();
    fragile.examAt = examIn(90);
    expect(pickDaily([fragile], daily())).toBeNull();
    fragile.examAt = examIn(-3);
    expect(pickDaily([fragile], daily())).toBeNull();
  });

  it("à retard égal, le dossier à examen proche passe devant", () => {
    const other = review({ deck: "École::PC::Ch1", stabilityDays: 10, agoDays: 30 });
    const exam = review({ deck: "École::Maths::Ch1", stabilityDays: 10, agoDays: 29 });
    expect(pickDaily([other, exam], daily())).toBe(other); // sans examen : la plus oubliée
    exam.examAt = examIn(5);
    expect(pickDaily([other, exam], daily())).toBe(exam);
  });

  it("plafonne la part des cartes d'examen pour ne pas affamer les autres matières", () => {
    const other = review({ deck: "École::PC::Ch1", stabilityDays: 10, agoDays: 30 });
    const exam = review({ deck: "École::Maths::Ch1", stabilityDays: 10, agoDays: 29 });
    exam.examAt = examIn(20); // urgence ≈ 0,56 : plafond ≈ 0,47
    const urg = 1 - 20 / 45;
    // Début de session ou part raisonnable : l'examen passe devant
    expect(pickDaily([other, exam], daily({ picked: 2, examPicked: 2, examUrgency: urg }))).toBe(exam);
    expect(pickDaily([other, exam], daily({ picked: 10, examPicked: 4, examUrgency: urg }))).toBe(exam);
    // Part dépassée (6 sur 10 > 47 %) : on revient au classement normal, la carte la plus oubliée gagne
    expect(pickDaily([other, exam], daily({ picked: 10, examPicked: 6, examUrgency: urg }))).toBe(other);
    // Même une carte d'examen non due n'est pas rappelée quand le plafond est atteint
    const future = futureDue(review({ stabilityDays: 4, agoDays: 2 }));
    future.examAt = examIn(5);
    expect(pickDaily([future], daily({ picked: 10, examPicked: 10, examUrgency: 0.9 }))).toBeNull();
  });

  it("introduit les nouvelles cartes plus vite dans la matière dont l'examen approche", () => {
    const maths = fresh("École::Maths::Ch1");
    const pc = fresh("École::PC::Ch1");
    const introduced = new Map([["École::Maths", 1], ["École::PC", 1]]);
    expect(pickDaily([maths, pc], daily({ newQuota: 10, elapsedFrac: 0.5, introduced }))).toBe(maths); // égalité : ordre naturel
    pc.examAt = examIn(3);
    expect(pickDaily([maths, pc], daily({ newQuota: 10, elapsedFrac: 0.5, introduced }))).toBe(pc);
  });

  it("planStats compte les cartes à consolider avant l'examen", () => {
    const fragile = futureDue(review({ stabilityDays: 4, agoDays: 2 }));
    const solid = futureDue(review({ stabilityDays: 80, agoDays: 1 }));
    const dueNow = review({ agoDays: 30 });
    const cards = [fragile, solid, dueNow].map((c) => c.card);
    const base = { now: NOW, newDoneToday: 0, newPerDay: 10, remainingMs: 20 * 60_000, avgMs: 20_000 };
    expect(planStats(cards, base).examExtra).toBe(0);
    const exam = { examAt: new Map([["d1", examIn(5)]]) };
    expect(planStats(cards, { ...base, exam })).toMatchObject({ examExtra: 1, dueReviews: 1 });
    // les cartes suspendues ne comptent pas
    fragile.card.suspended = true;
    expect(planStats(cards, { ...base, exam }).examExtra).toBe(0);
  });
});

describe("retrievability : même résultat que l'API de ts-fsrs", () => {
  it("coïncide sur des cartes variées", async () => {
    const { fsrs, generatorParameters } = await import("ts-fsrs");
    const { retrievability } = await import("./scheduler");
    for (const retention of [0.85, 0.9, 0.95]) {
      const reference = fsrs(generatorParameters({ request_retention: retention, enable_fuzz: false }));
      for (let i = 0; i < 200; i++) {
        const c = review({ stabilityDays: 0.5 + i * 0.7, agoDays: i * 0.37 });
        const at = new Date(NOW.getTime() + (i % 40) * DAY * 0.9);
        expect(retrievability(c.card, at, retention)).toBeCloseTo(reference.get_retrievability(c.card.fsrs, at, false), 10);
      }
    }
    expect(retrievability(fresh("a").card, NOW)).toBe(0);
  });
});

describe("cartes de contrôle", () => {
  const future = (c: Cand, days = 5) => {
    c.card.due = new Date(NOW.getTime() + days * DAY);
    c.card.fsrs.due = c.card.due;
    return c;
  };
  const due = () => Array.from({ length: 12 }, () => review({ agoDays: 20, stabilityDays: 8 }));
  const notDue = () => Array.from({ length: 6 }, () => future(review({ agoDays: 10, stabilityDays: 30 })));
  const first = () => 0; // tirage déterministe

  it("n'apparaissent pas au début de la session ni quand le quota est nul", () => {
    const pool = [...due(), ...notDue()];
    expect(pickDaily(pool, daily({ probeQuota: 3, picked: 0 }), first)?.probe).toBeUndefined();
    expect(pickDaily(pool, daily({ probeQuota: 3, picked: 3 }), first)?.probe).toBeUndefined();
    expect(pickDaily(pool, daily({ probeQuota: 0, picked: 4 }), first)?.probe).toBeUndefined();
    expect(pickDaily(pool, daily({ picked: 4 }), first)?.probe).toBeUndefined(); // quota absent = aucune
  });

  it("une carte non due, assez ancienne, est servie à la 5e carte puis toutes les 7 cartes jusqu'au quota", () => {
    const pool = [...due(), ...notDue()];
    const at = (picked: number, shown = 0) => pickDaily(pool, daily({ probeQuota: 2, probesShown: shown, picked }), first);
    const p = at(4)!;
    expect(p.probe).toBe(true);
    expect(p.card.due.getTime()).toBeGreaterThan(NOW.getTime());
    expect(at(5)?.probe).toBeUndefined();
    expect(at(10)?.probe).toBeUndefined();
    expect(at(11, 1)?.probe).toBe(true);
    expect(at(18, 2)?.probe).toBeUndefined(); // quota atteint
  });

  it("la copie renvoyée porte le drapeau, jamais la carte du pool", () => {
    const pool = [...due(), ...notDue()];
    const p = pickDaily(pool, daily({ probeQuota: 1, picked: 4 }), first)!;
    expect(pool.some((c) => c.probe)).toBe(false);
    expect(pool.find((c) => c.card.id === p.card.id)?.probe).toBeUndefined();
  });

  it("ignore les cartes dues, trop récentes, pas encore apprises ou dont la note est déjà vue", () => {
    const recent = future(review({ agoDays: 1, stabilityDays: 30 }));
    const learning = future(review({ agoDays: 10 }));
    learning.card.fsrs.state = State.Learning;
    const buried = future(review({ agoDays: 10, stabilityDays: 30 }));
    const ok = future(review({ agoDays: 10, stabilityDays: 30 }));
    const st = daily({ probeQuota: 1, picked: 4, buried: new Set([buried.note.id]) });
    expect(pickDaily([...due(), recent, learning, buried, ok], st, first)?.card.id).toBe(ok.card.id);
    // aucune candidate : la session continue normalement
    const none = pickDaily([...due(), recent, buried], st, first)!;
    expect(none.probe).toBeUndefined();
  });

  it("une carte d'apprentissage dont l'heure est venue passe avant le contrôle", () => {
    const l = review({ agoDays: 0 });
    l.card.fsrs.state = State.Learning;
    l.card.due = new Date(NOW.getTime() - 1000);
    expect(pickDaily([l, ...notDue()], daily({ probeQuota: 3, picked: 4 }), first)).toBe(l);
  });
});

describe("resumeAfterUndo", () => {
  const due = () => Array.from({ length: 2 }, () => review({ agoDays: 20, stabilityDays: 8 }));

  it("rend la carte sautée (version du pool), avec son drapeau de contrôle", () => {
    const [a, b] = due();
    const skipped = { ...b, probe: true as const };
    const r = resumeAfterUndo([a, b], skipped, () => false)!;
    expect(r.card.id).toBe(b.card.id);
    expect(r.probe).toBe(true);
    expect(b.probe).toBeUndefined(); // le pool reste propre
    expect(resumeAfterUndo([a, b], b, () => false)).toBe(b);
  });

  it("renvoie null si la carte a disparu ou si sa note a déjà été vue", () => {
    const [a, b] = due();
    expect(resumeAfterUndo([a], b, () => false)).toBeNull();
    expect(resumeAfterUndo([a, b], b, (id) => id === b.note.id)).toBeNull();
  });
});
