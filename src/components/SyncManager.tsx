"use client";

import { useEffect } from "react";
import { startAutoSync } from "@/lib/sync-client";

/** Démarre la synchronisation automatique (sans effet tant que l'appareil n'est pas connecté). */
export function SyncManager() {
  useEffect(() => startAutoSync(), []);
  return null;
}
