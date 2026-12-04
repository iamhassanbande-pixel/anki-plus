import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db";
import { setFsrsWeights } from "./fsrs-weights";

export interface Settings {
  /** Durée de la session quotidienne. */
  dailyMinutes: number;
  /** Objectif de régularité : jours à réviser par semaine (1–7). Plus souple qu'une série sans faille. */
  weeklyGoalDays: number;
  /** Demander « Je sais / Pas sûr » avant de retourner une carte déjà vue (alimente la page Statistiques). */
  confidence: boolean;
  /** Durée de la mini-session (« juste quelques minutes »), pour les jours sans énergie. */
  miniMinutes: number;
  /** Nouvelles cartes introduites par jour, tous dossiers confondus. */
  newPerDay: number;
  /** Probabilité visée de se souvenir d'une carte le jour de sa révision (0.80–0.97). */
  retention: number;
  /** Cartes de contrôle par session du jour : cartes déjà apprises, pas dues, tirées au hasard pour mesurer l'oubli réel (0 : aucune). */
  probes: number;
  /** Entraînement par dossier : part de cartes « points faibles ». */
  focusRatio: number;
  /** Entraînement par dossier : cartes par série avant le point d'étape. */
  focusBatch: number;
  /** Les réponses données en entraînement alimentent le planning FSRS. */
  focusUpdatesSchedule: boolean;
  /** Noter une carte en la faisant glisser (← à revoir, → bon, ↑ facile, ↓ difficile). */
  swipeGrading: boolean;
  /** Légère vibration à l'affichage de la réponse, au glissement et à la note. */
  haptics: boolean;
  /** Pluie douce pendant la session du jour (toujours le même son : il devient le signal « mode révision »). */
  ambient: boolean;
  /** Court carillon à la fin de la session du jour. */
  endSound: boolean;
  /** Volume de la pluie (0,1–1). */
  ambientVolume: number;
  /** Paramètres FSRS optimisés sur ton historique (21 poids) ; absents : valeurs par défaut. */
  fsrsParams?: number[];
  /** Résultat de la dernière optimisation appliquée. */
  fsrsInfo?: { at: string; reviews: number; lossBefore: number; lossAfter: number };
}

export const DEFAULT_SETTINGS: Settings = {
  dailyMinutes: 20,
  weeklyGoalDays: 5,
  confidence: true,
  miniMinutes: 3,
  newPerDay: 10,
  retention: 0.9,
  probes: 3,
  focusRatio: 0.8,
  focusBatch: 20,
  focusUpdatesSchedule: true,
  swipeGrading: true,
  haptics: true,
  ambient: true,
  endSound: true,
  ambientVolume: 0.4,
};

const KEY = "app";

export async function loadSettings(): Promise<Settings> {
  const rec = await db.settings.get(KEY);
  const s = { ...DEFAULT_SETTINGS, ...((rec?.value as Partial<Settings>) ?? {}) };
  // Chaque écran lit les réglages avant de planifier : les paramètres FSRS personnalisés sont activés ici (et synchronisés).
  setFsrsWeights(s.fsrsParams);
  return s;
}

export async function saveSettings(s: Settings) {
  setFsrsWeights(s.fsrsParams);
  await db.settings.put({ key: KEY, value: s });
}

/** Réglages courants (valeurs par défaut tant que la base n'est pas lue). */
export function useSettings(): Settings | undefined {
  return useLiveQuery(loadSettings, []);
}

// ---------- temps passé en session quotidienne ----------

export interface DailyTime {
  /** Temps actif passé aujourd'hui en session quotidienne. */
  spentMs: number;
  /** Minutes ajoutées à la main (« +5 min »). */
  extraMs: number;
}

export const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export async function loadDaily(date = dateKey()): Promise<DailyTime> {
  const rec = await db.settings.get(`daily:${date}`);
  return { spentMs: 0, extraMs: 0, ...((rec?.value as Partial<DailyTime>) ?? {}) };
}

export async function saveDaily(t: DailyTime, date = dateKey()) {
  await db.settings.put({ key: `daily:${date}`, value: t });
}

export function useDaily(): DailyTime | undefined {
  return useLiveQuery(() => loadDaily(), []);
}
