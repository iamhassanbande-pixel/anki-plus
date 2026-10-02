// Retour haptique (vibration légère). À appeler depuis un geste de l'utilisateur (appui, glissement).
//
// - Android et la plupart des navigateurs : API Vibration.
// - iPhone : Safari n'a pas d'API de vibration. On utilise le « commutateur » natif (<input type="checkbox" switch>,
//   Safari 17.4+) dont l'activation déclenche le retour haptique du système. Astuce non documentée par Apple :
//   elle peut ne rien faire selon la version d'iOS ou les réglages (Sons et vibrations).

export type HapticKind = "tap" | "good" | "bad" | "tick";

const PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 8,
  tap: 12,
  good: 18,
  bad: [26, 40, 26],
};

let switchEl: HTMLLabelElement | null = null;

function iosTick() {
  if (typeof document === "undefined") return;
  if (!switchEl) {
    switchEl = document.createElement("label");
    switchEl.setAttribute("aria-hidden", "true");
    switchEl.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    switchEl.appendChild(input);
    document.body.appendChild(switchEl);
  }
  switchEl.click();
}

/** Déclenche le retour haptique ; sans effet si désactivé ou non pris en charge. */
export function haptic(kind: HapticKind, enabled = true) {
  if (!enabled || typeof navigator === "undefined") return;
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(PATTERNS[kind]);
    else iosTick();
  } catch {
    // le retour haptique n'est jamais essentiel
  }
}
