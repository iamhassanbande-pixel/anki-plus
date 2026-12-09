"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Rating, type Grade } from "ts-fsrs";
import { db, deckFamily, SEP, setNoteSuspended, type CardRec, type Confidence } from "@/lib/db";
import { GRADES, previewIntervals, reviewCard, startOfDay, State, undoReview } from "@/lib/scheduler";
import { isLeech, isStruggling, medianCardMs, PROBE_MAX, pickDaily, resumeAfterUndo, pickFocus, planStats, subjectOf, type Cand, type DailyState, type FocusState } from "@/lib/session";
import { effectiveExams, examActive, examUrgency } from "@/lib/exams";
import { effectiveRetention } from "@/lib/retention";
import { dateKey, loadDaily, loadSettings, saveDaily, type Settings } from "@/lib/settings";
import { currentStreak, loadActiveDays, milestoneFor, weekProgress } from "@/lib/streak";
import { directionGrade, SWIPE_LABEL, swipeState, type SwipeState } from "@/lib/gestures";
import { haptic } from "@/lib/haptics";
import { playChime, primeAmbient, primeChime, resumeAmbient, setAmbientVolume, startAmbient, stopAmbient } from "@/lib/ambient";
import { MathText } from "@/components/MathText";
import { Celebration } from "@/components/Celebration";
import { Icon } from "@/components/Icon";

const EXTRA_MS = 5 * 60_000;
/** Débordement toléré avant de considérer que la page défile (zone sûre en haut des iPhone à encoche, etc.). */
const SCROLL_TOLERANCE_PX = 72;

interface Engine {
  mode: "daily" | "focus";
  settings: Settings;
  /** Rétention visée par dossier (id → valeur), héritage compris. */
  retentionByDeck: Map<string, number>;
  pool: Cand[];
  budgetMs: number;
  /** Temps déjà dépensé quand la session démarre (pour le rythme des nouvelles cartes). */
  startSpentMs: number;
  daily: DailyState;
  focus: FocusState;
}

interface Last {
  prev: Cand;
  reviewId?: string;
  wasNew: boolean;
  correct: boolean;
  /** « Je sais » suivi d'un oubli. */
  over: boolean;
}

type Phase = "loading" | "already" | "running" | "checkpoint" | "done";

/** Vrai si ce message de félicitations a déjà été montré aujourd'hui (sinon le marque comme montré). */
function seenToday(kind: string): boolean {
  try {
    const key = `celebrated:${dateKey()}:${kind}`;
    if (localStorage.getItem(key)) return true;
    localStorage.setItem(key, "1");
    return false;
  } catch {
    return false;
  }
}

const norm = (s: string) => s.replace(/[$\s]/g, "").toLowerCase();
const clock = (ms: number) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function ReviewInner() {
  const params = useSearchParams();
  const deck = params.get("deck") ?? "all";
  const tag = params.get("tag");
  const mode: "daily" | "focus" = params.get("mode") === "focus" || params.get("free") === "1" ? "focus" : "daily";
  /** Mini-session : quelques minutes seulement, qui comptent quand même pour la série et la journée. */
  const mini = mode === "daily" && params.get("mini") === "1";

  const engine = useRef<Engine | null>(null);
  const shownAt = useRef(0);
  const spentRef = useRef(0);
  const extraRef = useRef(0);
  const lastRef = useRef<Last | null>(null);
  /** Carte affichée au moment d'un retour en arrière : elle n'a pas été répondue, elle revient après la correction. */
  const skippedRef = useRef<Cand | null>(null);
  const summary = useRef({ done: 0, correct: 0, newLearned: 0, overconfident: 0 });
  /** Confiance annoncée pour la carte affichée (absente si non demandée). */
  const confRef = useRef<Confidence | undefined>(undefined);

  const [phase, setPhase] = useState<Phase>("loading");
  const [item, setItem] = useState<Cand | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [spentMs, setSpentMs] = useState(0);
  const [stats, setStats] = useState({ done: 0, correct: 0, newLearned: 0, overconfident: 0 });
  const [cfg, setCfg] = useState({ budgetMs: 0, confidence: true, retention: 0.9, startSpentMs: 0, swipeGrading: true, haptics: true, ambient: false, ambientVolume: 0.4, retentionByDeck: new Map<string, number>() });
  const [drag, setDrag] = useState<SwipeState | null>(null);
  const [canVertical, setCanVertical] = useState(false);
  const [hintSeen, setHintSeen] = useState(() => {
    try { return typeof window !== "undefined" && localStorage.getItem("swipeHintSeen") === "1"; } catch { return false; }
  });
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const crossedRef = useRef(false);
  const [leftDue, setLeftDue] = useState(0);
  const [intervals, setIntervals] = useState<Record<Grade, string> | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [muted, setMuted] = useState(false);
  const [celebrate, setCelebrate] = useState<{ streak: number; milestone: number | null; goalReached: boolean } | null>(null);

  const { budgetMs } = cfg;
  const doneCount = stats.done;
  const timeUp = mode === "daily" && phase === "running" && budgetMs > 0 && spentMs >= budgetMs;

  const persist = useCallback(() => {
    if (mode === "daily") saveDaily({ spentMs: Math.round(spentRef.current), extraMs: extraRef.current });
  }, [mode]);

  /** Termine la session (ou marque un point d'étape) et compte ce qui reste dû dans le périmètre. */
  const finish = useCallback((next: "done" | "checkpoint") => {
    const e = engine.current;
    const now = Date.now();
    setLeftDue(e ? e.pool.filter((c) => c.card.fsrs.state !== State.New && c.card.due.getTime() <= now).length : 0);
    setItem(null);
    setPhase(next);
  }, []);

  const advance = useCallback(() => {
    const e = engine.current;
    if (!e) return;
    const now = Date.now();
    let picked: Cand | null = null;
    const skipped = skippedRef.current;
    skippedRef.current = null;
    if (skipped) picked = resumeAfterUndo(e.pool, skipped, (id) => (e.mode === "daily" ? e.daily.buried.has(id) : e.focus.buried.has(id)));
    if (e.mode === "daily") {
      const remaining = Math.max(0, e.budgetMs - spentRef.current);
      const span = Math.max(1, e.budgetMs - e.startSpentMs);
      e.daily.now = now;
      e.daily.endsAt = now + remaining;
      e.daily.elapsedFrac = Math.min(1, (spentRef.current - e.startSpentMs) / span);
      if (!picked) picked = pickDaily(e.pool, e.daily);
    } else {
      e.focus.now = now;
      if (!picked) picked = pickFocus(e.pool, e.focus);
      if (picked) {
        e.focus.seen.add(picked.card.id);
        e.focus.buried.add(picked.note.id);
        e.focus.recentIds = [...e.focus.recentIds, picked.card.id].slice(-3);
      }
    }
    if (!picked) return finish("done");
    setItem(picked);
    setRevealed(false);
    confRef.current = undefined;
    setIntervals(null);
    setTyped("");
    shownAt.current = now;
    setPhase("running");
  }, [finish]);

  // ----- chargement de la session -----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [settings, dailyT, decks, noteList] = await Promise.all([loadSettings(), loadDaily(), db.decks.toArray(), db.notes.toArray()]);
      const notes = new Map(noteList.map((n) => [n.id, n]));
      const deckName = new Map(decks.map((d) => [d.id, d.name]));
      const ids = deck === "all" ? decks.map((d) => d.id) : deckFamily(decks, deck);
      const scopeDepth = deck === "all" ? 0 : (deckName.get(deck) ?? "").split(SEP).length;

      const exams = effectiveExams(decks);
      const retentionByDeck = effectiveRetention(decks, settings.retention);
      let cards = (await db.cards.where("deckId").anyOf(ids).toArray()).filter((c) => notes.has(c.noteId) && !c.suspended);
      if (tag) cards = cards.filter((c) => notes.get(c.noteId)!.tags.includes(tag));
      const pool: Cand[] = cards.map((card) => {
        const name = deckName.get(card.deckId) ?? "";
        return { card, note: notes.get(card.noteId)!, deckName: name, subject: subjectOf(name, scopeDepth), examAt: exams.get(card.deckId)?.at };
      });

      const now = new Date();
      const reviewsToday = await db.reviews.where("reviewedAt").aboveOrEqual(startOfDay(now)).toArray();
      const recent = await db.reviews.orderBy("reviewedAt").reverse().limit(200).toArray();
      const newToday = reviewsToday.filter((r) => r.state === State.New);
      const byId = new Map(pool.map((c) => [c.card.id, c]));
      const introduced = new Map<string, number>();
      for (const r of newToday) {
        const s = byId.get(r.cardId)?.subject;
        if (s) introduced.set(s, (introduced.get(s) ?? 0) + 1);
      }

      const fullBudgetMs = settings.dailyMinutes * 60_000 + dailyT.extraMs;
      // Mini-session : le chrono s'arrête après quelques minutes (le temps compte dans la journée).
      const budgetMs = mini ? Math.min(fullBudgetMs, dailyT.spentMs + settings.miniMinutes * 60_000) : fullBudgetMs;
      const plan = planStats(cards, {
        exam: { examAt: new Map([...exams].map(([id, e]) => [id, e.at])), retention: settings.retention },
        now,
        newDoneToday: newToday.length,
        newPerDay: settings.newPerDay,
        remainingMs: Math.max(0, budgetMs - dailyT.spentMs),
        avgMs: medianCardMs(recent.map((r) => r.durationMs)),
      });

      if (cancelled) return;
      spentRef.current = dailyT.spentMs;
      extraRef.current = dailyT.extraMs;
      setSpentMs(dailyT.spentMs);
      summary.current = { done: 0, correct: 0, newLearned: 0, overconfident: 0 };
      lastRef.current = null;
      setCanUndo(false);
      setStats({ ...summary.current });
      setCfg({ budgetMs, confidence: settings.confidence, retention: settings.retention, startSpentMs: dailyT.spentMs, swipeGrading: settings.swipeGrading, haptics: settings.haptics, ambient: settings.ambient, ambientVolume: settings.ambientVolume, retentionByDeck });
      setNotice(mode === "daily" && plan.newSuspended ? "Beaucoup de retard : les nouvelles cartes sont suspendues aujourd’hui." : "");
      engine.current = {
        mode,
        settings,
        retentionByDeck,
        pool,
        budgetMs,
        startSpentMs: dailyT.spentMs,
        daily: {
          now: Date.now(),
          endsAt: Date.now(),
          elapsedFrac: 0,
          // En mini-session, les révisions dues passent avant le neuf (sinon 3 minutes ne serviraient qu'à introduire des cartes).
          newQuota: mini && plan.dueReviews + plan.dueLearning + plan.examExtra > 0 ? 0 : plan.newToday,
          newShown: 0,
          buried: new Set(),
          recentSubjects: [],
          introduced,
          retention: settings.retention,
          picked: 0,
          examPicked: 0,
          // Pas de contrôle en mini-session : ces quelques minutes sont pour les cartes qui comptent aujourd'hui.
          probeQuota: mini ? 0 : Math.min(PROBE_MAX, Math.max(0, Math.round(settings.probes))),
          probesShown: 0,
          examUrgency: Math.max(0, ...pool.map((c) => (c.examAt === undefined ? 0 : examUrgency(c.examAt, Date.now())))),
        },
        focus: { now: Date.now(), ratio: settings.focusRatio, seen: new Set(), buried: new Set(), recentIds: [], retention: settings.retention },
      };
      if (mode === "daily" && dailyT.spentMs >= budgetMs) setPhase("already");
      else advance();
    })();
    return () => {
      cancelled = true;
    };
  }, [deck, tag, mode, mini, reload, advance]);

  // ----- chronomètre : temps actif uniquement (onglet visible, hors pause) -----
  useEffect(() => {
    if (phase !== "running" || paused || mode !== "daily") return;
    let last = performance.now();
    const tick = setInterval(() => {
      const t = performance.now();
      const dt = t - last;
      last = t;
      if (document.visibilityState !== "visible") return;
      spentRef.current += dt;
      setSpentMs(spentRef.current);
    }, 500);
    const save = setInterval(persist, 5000);
    const onHide = () => document.visibilityState === "hidden" && persist();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(tick);
      clearInterval(save);
      document.removeEventListener("visibilitychange", onHide);
      persist();
    };
  }, [phase, paused, mode, persist]);

  // ----- pluie douce : seulement pendant la session du jour, en cours (pas en pause, pas à l'écran de fin) -----
  const volumeRef = useRef(0.4);
  useEffect(() => {
    volumeRef.current = cfg.ambientVolume;
    setAmbientVolume(cfg.ambientVolume);
  }, [cfg.ambientVolume]);
  const soundOn = mode === "daily" && cfg.ambient && !muted && phase === "running" && !paused;
  useEffect(() => {
    if (!soundOn) return;
    startAmbient(volumeRef.current);
    // Après un rechargement, iOS n'autorise le son qu'après un premier appui
    const unlock = () => resumeAmbient();
    const onVisible = () => document.visibilityState === "visible" && resumeAmbient();
    window.addEventListener("pointerdown", unlock);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      document.removeEventListener("visibilitychange", onVisible);
      stopAmbient();
    };
  }, [soundOn]);

  // Le carillon de fin ne peut jouer que si le navigateur l'a autorisé : on le prépare au premier appui de la session.
  useEffect(() => {
    const unlock = () => primeChime();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  // ----- fin de la session du jour : carillon, série, paliers, objectif de la semaine -----
  useEffect(() => {
    if (phase !== "done" || mode !== "daily" || stats.done === 0) return;
    let cancelled = false;
    (async () => {
      const now = new Date();
      const days = await loadActiveDays(new Date(startOfDay(now).getTime() - 400 * 86_400_000));
      if (cancelled) return;
      const settings = engine.current?.settings;
      const streak = currentStreak(days, now);
      const milestone = milestoneFor(streak);
      // « === » : on fête le jour où l'objectif est atteint, pas tous les jours suivants de la semaine
      const reachedGoal = weekProgress(days, now).active === (settings?.weeklyGoalDays ?? 5);
      setCelebrate({ streak, milestone: milestone && !seenToday("milestone") ? milestone : null, goalReached: reachedGoal && !seenToday("goal") });
      if (settings?.endSound ?? true) playChime(settings?.ambientVolume ?? 0.4);
      haptic("good", settings?.haptics ?? true);
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, mode, stats.done]);

  const reveal = useCallback(() => {
    if (item) setIntervals(previewIntervals(item.card, new Date(), cfg.retentionByDeck.get(item.card.deckId) ?? cfg.retention));
    haptic("tap", cfg.haptics);
    setRevealed(true);
    // Les glissements haut/bas ne sont permis que si la page ne défile pas (sinon ils sont réservés au défilement).
    setTimeout(() => setCanVertical(document.documentElement.scrollHeight - window.innerHeight <= SCROLL_TOLERANCE_PX), 80);
  }, [item, cfg.retention, cfg.retentionByDeck, cfg.haptics]);

  /** Affiche la réponse en enregistrant la confiance annoncée (« Je sais » / « Pas sûr »). */
  const revealWith = useCallback(
    (c: Confidence) => {
      confRef.current = c;
      reveal();
    },
    [reveal],
  );

  const grade = useCallback(
    async (g: Grade) => {
      const e = engine.current;
      if (!item || !e || busy) return;
      setBusy(true);
      haptic(g === Rating.Again ? "bad" : "good", cfg.haptics);
      const wasNew = item.card.fsrs.state === State.New;
      let updated: CardRec = item.card;
      let reviewId: string | undefined;
      if (e.mode === "daily" || e.settings.focusUpdatesSchedule) {
        ({ card: updated, reviewId } = await reviewCard(item.card, g, Date.now() - shownAt.current, e.retentionByDeck.get(item.card.deckId) ?? e.settings.retention, confRef.current, { probe: item.probe }));
      }
      const idx = e.pool.findIndex((c) => c.card.id === item.card.id);
      if (idx >= 0) e.pool[idx] = { ...item, probe: undefined, card: updated }; // le drapeau ne reste pas dans le pool

      if (e.mode === "daily") {
        e.daily.buried.add(item.note.id);
        e.daily.picked = (e.daily.picked ?? 0) + 1;
        if (item.probe) e.daily.probesShown = (e.daily.probesShown ?? 0) + 1;
        if (examActive(item.examAt, Date.now())) e.daily.examPicked = (e.daily.examPicked ?? 0) + 1;
        e.daily.recentSubjects = [...e.daily.recentSubjects, item.subject].slice(-6);
        if (wasNew) {
          e.daily.newShown++;
          e.daily.introduced.set(item.subject, (e.daily.introduced.get(item.subject) ?? 0) + 1);
        }
      } else if (g === Rating.Again) {
        e.focus.seen.delete(item.card.id); // une carte ratée peut revenir dans le tour
      }

      const correct = g !== Rating.Again;
      const over = confRef.current === "sure" && !correct;
      summary.current.done++;
      if (over) summary.current.overconfident++;
      if (correct) summary.current.correct++;
      if (wasNew) summary.current.newLearned++;
      lastRef.current = { prev: item, reviewId, wasNew, correct, over };
      setCanUndo(true);
      setStats({ ...summary.current });
      setBusy(false);

      // Le chrono ne coupe jamais une carte en cours : on termine seulement une fois celle-ci notée.
      if (e.mode === "daily" && spentRef.current >= e.budgetMs) {
        persist();
        finish("done");
      } else if (e.mode === "focus" && summary.current.done % e.settings.focusBatch === 0) {
        finish("checkpoint");
      } else advance();
    },
    [item, busy, advance, persist, finish, cfg.haptics],
  );

  /** Met de côté la note de la carte affichée (toutes ses cartes) et passe à la suivante. */
  const suspendCurrent = useCallback(async () => {
    const e = engine.current;
    if (!e || !item || busy) return;
    setBusy(true);
    await setNoteSuspended(item.note.id, true);
    e.pool = e.pool.filter((c) => c.note.id !== item.note.id);
    lastRef.current = null;
    setCanUndo(false);
    setBusy(false);
    advance();
  }, [item, busy, advance]);

  const undo = useCallback(async () => {
    const e = engine.current;
    const l = lastRef.current;
    if (!e || !l || busy) return;
    setBusy(true);
    if (l.reviewId !== undefined) await undoReview(l.prev.card, l.reviewId);
    const idx = e.pool.findIndex((c) => c.card.id === l.prev.card.id);
    if (idx >= 0) e.pool[idx] = { ...l.prev, probe: undefined };
    if (e.mode === "daily") {
      e.daily.buried.delete(l.prev.note.id);
      e.daily.picked = Math.max(0, (e.daily.picked ?? 1) - 1);
      if (l.prev.probe) e.daily.probesShown = Math.max(0, (e.daily.probesShown ?? 1) - 1);
      if (examActive(l.prev.examAt, Date.now())) e.daily.examPicked = Math.max(0, (e.daily.examPicked ?? 1) - 1);
      e.daily.recentSubjects.pop();
      if (l.wasNew) {
        e.daily.newShown--;
        e.daily.introduced.set(l.prev.subject, (e.daily.introduced.get(l.prev.subject) ?? 1) - 1);
      }
    } else {
      if (item) {
        e.focus.seen.delete(item.card.id);
        e.focus.buried.delete(item.note.id);
        e.focus.recentIds = e.focus.recentIds.filter((id) => id !== item.card.id);
      }
      e.focus.seen.add(l.prev.card.id);
    }
    skippedRef.current = item; // la carte affichée n'a pas été répondue : elle revient après la correction
    summary.current.done--;
    if (l.correct) summary.current.correct--;
    if (l.over) summary.current.overconfident--;
    if (l.wasNew) summary.current.newLearned--;
    lastRef.current = null;
    setCanUndo(false);
    setStats({ ...summary.current });
    setItem(l.prev);
    setRevealed(false);
    confRef.current = undefined;
    setIntervals(null);
    setTyped("");
    shownAt.current = Date.now();
    setBusy(false);
  }, [busy, item]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase !== "running" || !item || paused || e.target instanceof HTMLInputElement) return;
      const askConf = cfg.confidence && item.note.type !== "typed" && item.card.fsrs.state !== State.New;
      if (!revealed && askConf && (e.key === "1" || e.key === "2")) revealWith(e.key === "1" ? "sure" : "unsure");
      else if (!revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); reveal(); }
      else if (revealed && ["1", "2", "3", "4"].includes(e.key)) grade(GRADES[Number(e.key) - 1].grade);
      else if (revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); grade(GRADES[2].grade); }
      else if (e.key === "z" && canUndo) undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, item, paused, revealed, reveal, revealWith, cfg.confidence, grade, undo, canUndo]);

  // ----- écrans hors carte -----
  if (phase === "loading") return <p className="pt-10 text-center text-muted">Chargement…</p>;

  if (phase === "already") {
    return (
      <div className="review-screen pt-20 text-center">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-accent/10 text-accent"><Icon name="check" size={40} /></div>
        <h1 className="mt-5 text-title font-bold">Session du jour terminée</h1>
        <p className="mt-1 text-muted">Tu as déjà fait tes {clock(budgetMs).split(":")[0]} minutes aujourd’hui.</p>
        <div className="mt-6 flex flex-col items-center gap-3">
          <button
            onClick={() => {
              extraRef.current += EXTRA_MS;
              persist();
              setReload((n) => n + 1);
              setPhase("loading");
            }}
            className="btn bg-accent px-8"
          >
            +5 minutes
          </button>
          <Link href="/review?mode=focus" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">S’entraîner sur mes points faibles</Link>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm text-muted">Retour</Link>
        </div>
      </div>
    );
  }

  if (phase === "checkpoint" || phase === "done") {
    const s = stats;
    const left = leftDue;
    const rate = s.done ? Math.round((s.correct / s.done) * 100) : 0;
    return (
      <div className="review-screen pt-20 text-center">
        <div className={`mx-auto grid size-20 place-items-center rounded-full bg-accent/10 text-accent ${phase === "done" ? "pop-in" : ""}`}>
          <Icon name={phase === "done" ? "sparkle" : "check"} size={40} />
        </div>
        <h1 className="mt-5 text-title font-bold">
          {phase === "checkpoint" ? `${s.done} cartes déjà !` : s.done > 0 ? (mini ? "Mini-session faite" : "Session terminée") : mode === "daily" ? "Rien à réviser" : "Aucune carte ici"}
        </h1>
        {mini && phase === "done" && s.done > 0 && <p className="mt-1 text-sm text-muted">Ta série est sauvée : tu peux t’arrêter là.</p>}
        {s.done > 0 && (
          <p className="mt-1 text-muted">
            {s.done} carte{s.done > 1 ? "s" : ""} · {rate} % de réussite{s.newLearned ? ` · ${s.newLearned} nouvelle${s.newLearned > 1 ? "s" : ""}` : ""}
            {mode === "daily" ? ` · ${clock(spentMs - cfg.startSpentMs)}` : ""}
          </p>
        )}
        {phase === "done" && mode === "daily" && celebrate && s.done > 0 && (
          <div className="mt-3 space-y-1">
            <p className="pop-in flex items-center justify-center gap-2 text-lg font-semibold"><Icon name="flame" className="text-warn" />{celebrate.streak} jour{celebrate.streak > 1 ? "s" : ""} de suite</p>
            {celebrate.milestone && <p className="pop-in flex items-center justify-center gap-2 text-base font-semibold text-warn"><Icon name="trophy" size={20} />Palier atteint : {celebrate.milestone} jours !</p>}
            {celebrate.goalReached && <p className="pop-in flex items-center justify-center gap-2 text-base font-semibold text-ok"><Icon name="check-circle" size={20} />Objectif de la semaine atteint</p>}
            <Celebration count={celebrate.milestone ? 40 : 16} />
          </div>
        )}
        {s.overconfident > 0 && <p className="mt-1 text-sm text-warn">Confiance trompeuse : {s.overconfident} fois « Je sais » suivi d’un oubli. Ce sont tes vraies lacunes.</p>}
        {mode === "daily" && left > 0 && <p className="mt-1 text-sm text-muted">{left} carte{left > 1 ? "s" : ""} encore due{left > 1 ? "s" : ""} : les plus fragiles ont été faites en premier, le reste t’attend demain.</p>}
        <div className="mt-6 flex flex-col items-center gap-3">
          {phase === "checkpoint" ? (
            <>
              <button onClick={advance} className="btn bg-accent px-8">Continuer</button>
              <Link href="/" className="inline-flex min-h-11 items-center text-sm text-muted">Terminer</Link>
            </>
          ) : (
            <>
              <Link href="/" className="btn bg-accent px-8">Retour</Link>
              {mini && <Link href="/review" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">Continuer la session du jour</Link>}
              {mode === "daily" && <Link href="/review?mode=focus" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">S’entraîner sur mes points faibles</Link>}
            </>
          )}
        </div>
      </div>
    );
  }

  if (!item) return null;

  // ----- carte en cours -----
  const { card, note } = item;
  const m = note.mathematica;
  const cloze = note.type === "cloze";
  const flipped = note.type === "reversed" && card.ord === 1;
  const question = flipped ? note.back : note.front;
  const answer = flipped ? note.front : note.back;
  const isTyped = note.type === "typed";
  /** Carte déjà vue : on demande la confiance avant de retourner (pas pour une nouvelle carte ni une saisie). */
  const askConf = cfg.confidence && !isTyped && card.fsrs.state !== State.New;
  const ok = isTyped && revealed && norm(typed) === norm(note.back);
  const remainingMs = Math.max(0, budgetMs - spentMs);

  // ----- notation par glissement -----
  const swipeOn = cfg.swipeGrading && revealed && !busy;
  const markHintSeen = () => {
    setHintSeen(true);
    try { localStorage.setItem("swipeHintSeen", "1"); } catch {}
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeOn || (e.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    startRef.current = { x: e.clientX, y: e.clientY };
    crossedRef.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // garde le glissement même si le doigt sort de la zone
    } catch {
      // sans capture, le glissement fonctionne quand même tant que le doigt reste sur la carte
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s0 = startRef.current;
    if (!s0) return;
    const st = swipeState(e.clientX - s0.x, e.clientY - s0.y, canVertical);
    const reached = st.grade !== null;
    if (reached !== crossedRef.current) {
      crossedRef.current = reached;
      if (reached) haptic("tick", cfg.haptics);
    }
    setDrag(st.progress === 0 ? null : st);
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const s0 = startRef.current;
    startRef.current = null;
    if (!s0) return;
    const st = swipeState(e.clientX - s0.x, e.clientY - s0.y, canVertical);
    setDrag(null);
    if (commit && st.grade) {
      markHintSeen();
      grade(st.grade);
    }
  };
  const dragLabel = drag ? SWIPE_LABEL[directionGrade(drag.dx, drag.dy)] : null;

  return (
    <div className="review-screen flex min-h-[calc(100dvh-max(1rem,env(safe-area-inset-top)))] flex-col">
      <header className="flex items-center justify-between text-sm text-muted">
        <Link href="/" className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2"><Icon name="x" size={18} />Quitter</Link>
        {mode === "daily" ? (
          <span className={`text-base font-semibold tabular-nums ${timeUp ? "text-warn" : ""}`}>{clock(remainingMs)}</span>
        ) : (
          <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-medium tabular-nums">Entraînement · {doneCount}</span>
        )}
        <span className="-mr-2 flex items-center">
          {mode === "daily" && cfg.ambient && (
            <button onClick={() => { setMuted((m) => !m); primeAmbient(); }} className="grid size-11 place-items-center" aria-label={muted ? "Remettre la pluie" : "Couper la pluie"} aria-pressed={!muted}><Icon name="rain" size={20} className={muted ? "opacity-40" : ""} /></button>
          )}
          {mode === "daily" && <button onClick={() => setPaused(true)} className="grid size-11 place-items-center" aria-label="Pause"><Icon name="pause" size={20} /></button>}
          {canUndo && <button onClick={undo} disabled={busy} className="grid size-11 place-items-center text-accent" aria-label="Annuler la dernière réponse"><Icon name="undo" size={20} /></button>}
          <Link href={`/edit?id=${note.id}`} className="grid size-11 place-items-center" aria-label="Modifier la carte"><Icon name="pen" size={20} /></Link>
        </span>
      </header>
      {mode === "daily" && budgetMs > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-raised">
          <div className={`h-full ${timeUp ? "bg-warn" : "bg-accent"}`} style={{ width: `${Math.min(100, (spentMs / budgetMs) * 100)}%` }} />
        </div>
      )}
      {timeUp && <p className="mt-2 rounded-xl border border-warn/40 bg-card px-3 py-2 text-center text-footnote text-warn">Temps écoulé : termine cette carte, la session s’arrêtera ensuite.</p>}
      {notice && !timeUp && doneCount === 0 && <p className="mt-2 rounded-xl border border-warn/40 bg-card px-3 py-2 text-center text-footnote text-warn">{notice}</p>}

      {paused ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <div className="grid size-20 place-items-center rounded-full bg-raised text-muted"><Icon name="pause" size={36} /></div>
          <p className="text-muted">Chrono en pause</p>
          <button onClick={() => setPaused(false)} className="btn bg-accent px-10">Reprendre</button>
        </div>
      ) : (
        <>
          <div
            className="flex flex-1 select-none flex-col justify-center gap-4 py-6"
            style={swipeOn ? { touchAction: canVertical ? "none" : "pan-y" } : undefined}
            onClick={() => !revealed && !isTyped && !askConf && reveal()}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => endDrag(e, true)}
            onPointerCancel={(e) => endDrag(e, false)}
          >
            <p className="mx-2 text-center text-footnote text-muted">{item.deckName.replaceAll(SEP, " › ")}</p>
            {item.probe && <p className="mx-2 text-center text-footnote text-info">Contrôle : cette carte n’était pas prévue aujourd’hui, elle sert à mesurer ta mémoire.</p>}
            {isLeech(card) && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-bad/40 bg-card px-3 py-2 text-footnote text-bad">
                <span className="flex items-start gap-2"><Icon name="alert" size={16} className="mt-0.5 shrink-0" />Carte rebelle : {card.fsrs.lapses} oublis. Reformule-la ou mets-la de côté.</span>
                <span className="flex shrink-0 flex-col gap-1">
                  <Link href={`/edit?id=${note.id}`} className="font-medium underline">Modifier</Link>
                  <Link href={`/add?from=${note.id}`} className="font-medium underline">Couper en deux</Link>
                  <button onClick={suspendCurrent} disabled={busy} className="font-medium underline">Suspendre</button>
                </span>
              </div>
            )}
            {revealed && isStruggling(card) && (
              <div className="rounded-xl border border-warn/40 bg-card px-3 py-2 text-footnote text-warn">
                <p className="flex items-start gap-2"><Icon name="alert" size={16} className="mt-0.5 shrink-0" />Ratée {card.fsrs.lapses} fois. Une carte qu’on rate souvent est souvent trop chargée : une seule idée par carte.</p>
                <p className="mt-1 flex gap-4">
                  <Link href={`/edit?id=${note.id}`} className="font-medium underline">Reformuler</Link>
                  <Link href={`/add?from=${note.id}`} className="font-medium underline">Couper en deux</Link>
                </p>
              </div>
            )}
            <div
              className="swipe-card relative space-y-4"
              data-dragging={drag ? "" : undefined}
              style={{ transform: drag ? `translate(${drag.dx * 0.7}px, ${drag.dy * 0.7}px) rotate(${drag.dx / 25}deg)` : undefined }}
            >
            {dragLabel && drag && (
              <span
                className={`pointer-events-none absolute inset-x-0 top-2 z-10 mx-auto w-fit rounded-full px-5 py-2 text-base font-bold shadow-float ${dragLabel.color}`}
                style={{ opacity: drag.grade ? 1 : 0.35 + 0.5 * drag.progress }}
              >
                {dragLabel.arrow} {dragLabel.text}
              </span>
            )}
            <div className="surface rounded-2xl bg-linear-to-br from-card to-raised p-6 text-xl font-semibold leading-relaxed tracking-tight">
              {cloze ? <MathText text={note.front} mathematica={m} active={card.ord} reveal={revealed} /> : <MathText text={question} mathematica={m} />}
            </div>

            {isTyped && !revealed && (
              <form onSubmit={(e) => { e.preventDefault(); reveal(); }} className="flex gap-2">
                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ta réponse…" autoCapitalize="off" autoCorrect="off" className="field" />
                <button className="btn bg-accent">OK</button>
              </form>
            )}

            {revealed && (
              <>
                {isTyped && (
                  <p className={`rounded-xl px-4 py-2.5 text-center font-medium ${ok ? "bg-ok/15 text-ok" : "bg-bad/15 text-bad"}`}>
                    {ok ? "✓ Correct" : `✗ Ta réponse : ${typed || "(vide)"}`}
                  </p>
                )}
                {(cloze ? note.back : true) && (
                  <div className="surface rounded-2xl bg-linear-to-br from-card to-raised p-6 text-xl leading-relaxed">
                    <MathText text={cloze ? note.back : answer || "—"} mathematica={m} />
                  </div>
                )}
              </>
            )}
            </div>
            {revealed && cfg.swipeGrading && !hintSeen && (
              <p className="text-center text-footnote text-muted">
                Glisse la carte : ← à revoir · → bon{canVertical ? " · ↑ facile · ↓ difficile" : ""}
              </p>
            )}
            {note.tags.length > 0 && <p className="text-center text-footnote text-muted">{note.tags.map((t) => `#${t}`).join("  ")}</p>}
          </div>

          <div className="pb-[max(1rem,env(safe-area-inset-bottom))]">
            {!revealed ? (
              !isTyped &&
              (askConf ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button onClick={() => revealWith("sure")} className="btn min-h-[4.5rem] gap-2 rounded-2xl bg-ok py-5 text-lg"><Icon name="check-circle" size={22} />Je sais</button>
                  <button onClick={() => revealWith("unsure")} className="btn min-h-[4.5rem] gap-2 rounded-2xl bg-warn py-5 text-lg"><Icon name="help" size={22} />Pas sûr</button>
                </div>
              ) : (
                <button onClick={reveal} className="btn min-h-[4.5rem] w-full rounded-2xl bg-accent py-5 text-lg">Afficher la réponse</button>
              ))
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {GRADES.map(({ grade: g, label, style }) => (
                  <button key={g} onClick={() => grade(g)} disabled={busy} className={`btn flex min-h-[5rem] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-3 text-[0.9375rem] ${style}`}>
                    <span className="text-xs font-medium tabular-nums opacity-80">{intervals?.[g] ?? " "}</span>
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function Review() {
  return (
    <Suspense fallback={<p className="pt-10 text-center text-muted">Chargement…</p>}>
      <ReviewInner />
    </Suspense>
  );
}
