"use client";

import { useEffect } from "react";

/** Active le mode hors-ligne (production uniquement, pour ne pas gêner le développement). */
export function SWRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
