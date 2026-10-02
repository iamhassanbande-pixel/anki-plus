"use client";

import { useEffect } from "react";

/** Demande au navigateur de ne pas effacer les données de l'app (Safari le fait sur les sites peu visités). */
export function StorageGuard() {
  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {});
  }, []);
  return null;
}
