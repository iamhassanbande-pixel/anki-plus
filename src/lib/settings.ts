import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db";

export interface Settings {
  /** Durée de la session quotidienne. */
  dailyMinutes: number;
  /** Nouvelles cartes introduites par jour, tous dossiers confondus. */
  newPerDay: number;
  /** Probabilité visée de se souvenir d'une carte le jour de sa révision (0.80–0.97). */
  retention: number;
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
}

export const DEFAULT_SETTINGS: Settings = {
  dailyMinutes: 20,
  newPerDay: 10,
  retention: 0.9,
  focusRatio: 0.8,
  focusBatch: 20,
  focusUpdatesSchedule: true,
  swipeGrading: true,
  haptics: true,
};

const KEY = "app";

export async function loadSettings(): Promise<Settings> {
  const rec = await db.settings.get(KEY);
  return { ...DEFAULT_SETTINGS, ...((rec?.value as Partial<Settings>) ?? {}) };
}

export async function saveSettings(s: Settings) {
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
