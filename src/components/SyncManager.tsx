"use client";

import { useEffect } from "react";
import { startAutoSync } from "@/lib/sync-client";

/** Démarre la synchronisation automatique (sans effet si Supabase n'est pas configuré). */
export function SyncManager() {
  useEffect(() => startAutoSync(), []);
  return null;
}
