/**
 * useTerminatedChannelsStore — Store global des channels SOS terminés.
 *
 * Centralise les channel_names d'appels SOS qui ont été :
 *   - décrochés par un opérateur (claim atomique réussi)
 *   - refusés (abandoned)
 *   - terminés côté backend (status: completed/missed/failed)
 *   - pris par un autre opérateur (call_queue.status → answered)
 *
 * Permet à tous les composants (GlobalIncomingCallsTerminal, Index.tsx,
 * autres onglets opérateurs via Realtime) de filtrer immédiatement ces
 * channels sans attendre un refetch ni dépendre de window.dispatchEvent.
 *
 * TTL: 120 secondes par entrée (auto-cleanup toutes les 30s).
 *
 * ⚠️ Phase B — Étape 2 : double-écriture en parallèle de l'existant.
 *    Aucun consommateur ne lit encore depuis ce store.
 */

import { create } from "zustand";

const TTL_MS = 120_000;
const CLEANUP_INTERVAL_MS = 30_000;

interface TerminatedChannelsState {
  /** Map<channelName, timestamp> — timestamp = moment où le channel a été marqué terminé */
  terminated: Map<string, number>;
  /** Marque un channel comme terminé. No-op si déjà présent. */
  markTerminated: (channelName: string) => void;
  /** Vérifie si un channel est terminé (et non expiré). */
  isTerminated: (channelName: string) => boolean;
  /** Supprime les entrées expirées (> TTL). Appelé par l'auto-cleanup. */
  cleanup: () => void;
  /** Retourne un Set<string> des channels actuellement terminés. */
  getTerminatedSet: () => Set<string>;
}

export const useTerminatedChannelsStore = create<TerminatedChannelsState>((set, get) => ({
  terminated: new Map(),

  markTerminated: (channelName: string) => {
    if (!channelName) return;
    const current = get().terminated;
    if (current.has(channelName)) return;
    const next = new Map(current);
    next.set(channelName, Date.now());
    set({ terminated: next });
  },

  isTerminated: (channelName: string) => {
    if (!channelName) return false;
    const ts = get().terminated.get(channelName);
    if (ts === undefined) return false;
    return Date.now() - ts < TTL_MS;
  },

  cleanup: () => {
    const current = get().terminated;
    if (current.size === 0) return;
    const now = Date.now();
    let changed = false;
    const next = new Map<string, number>();
    for (const [ch, ts] of current) {
      if (now - ts < TTL_MS) {
        next.set(ch, ts);
      } else {
        changed = true;
      }
    }
    if (changed) set({ terminated: next });
  },

  getTerminatedSet: () => new Set(get().terminated.keys()),
}));

// ── Auto-cleanup global (lancé une seule fois au chargement du module) ─────
if (typeof window !== "undefined") {
  setInterval(() => {
    useTerminatedChannelsStore.getState().cleanup();
  }, CLEANUP_INTERVAL_MS);
}

/** Hook pratique : retourne le Set<string> à jour, mémoïsé par Zustand. */
export function useTerminatedChannelsSet(): Set<string> {
  return useTerminatedChannelsStore((s) => {
    // Recalcul automatique à chaque changement de la Map (référence change)
    return new Set(s.terminated.keys());
  });
}

/** Helper non-React : pour usage dans des callbacks/handlers. */
export function markChannelTerminated(channelName: string): void {
  useTerminatedChannelsStore.getState().markTerminated(channelName);
}

/** Helper non-React : check synchrone. */
export function isChannelTerminated(channelName: string): boolean {
  return useTerminatedChannelsStore.getState().isTerminated(channelName);
}
