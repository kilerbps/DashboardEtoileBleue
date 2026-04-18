/**
 * ============================================================================
 * useCallSound — Sonnerie d'appel avec activation automatique
 * ============================================================================
 *
 * L'AudioContext est créé automatiquement et tenté en resume dès le
 * chargement. Si le navigateur bloque (autoplay policy), on installe
 * un listener sur le premier clic/touche/toucher pour débloquer
 * silencieusement — sans bannière visible.
 *
 * Compatible Safari, Chrome, Firefox, Edge.
 * ============================================================================
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

export type CallPriority = "critical" | "high" | "medium" | "low";

// ── Singleton state ────────────────────────────────────────────────────────

type SoundState = {
  ctx: AudioContext | null;
  masterGain: GainNode | null;
  ready: boolean;
  ringingIntervalId: number | null;
  dialIntervalId: number | null;
};

type RingRequest = {
  priority?: CallPriority;
  callerRole?: string;
  updatedAt: number;
};

type RingPattern = {
  play: () => void;
  interval: number;
  notificationTitle: string;
  notificationBody: string;
  rank: number;
};

const state: SoundState = {
  ctx: null,
  masterGain: null,
  ready: false,
  ringingIntervalId: null,
  dialIntervalId: null,
};

const activeRingRequests = new Map<string, RingRequest>();
let nextRingSourceId = 0;

// Simple pub/sub for React to know when `ready` changes
let listeners: Array<() => void> = [];
function emitChange() {
  listeners.forEach((l) => l());
}
function subscribe(cb: () => void) {
  listeners.push(cb);
  return () => {
    listeners = listeners.filter((l) => l !== cb);
  };
}
function getSnapshot() {
  return state.ready;
}

// ── AudioContext helpers ──────────────────────────────────────────────────

function getAudioContextCtor(): (typeof AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Attempts to create/resume AudioContext.
 * Can be called from anywhere — will silently fail if browser blocks it.
 */
export async function activateAudio(): Promise<boolean> {
  if (state.ready && state.ctx && state.ctx.state === "running") return true;

  const Ctor = getAudioContextCtor();
  if (!Ctor) return false;

  try {
    if (!state.ctx || state.ctx.state === "closed") {
      state.ctx = new Ctor({ latencyHint: "interactive" });
    }

    if (state.ctx.state === "suspended") {
      await state.ctx.resume();
    }

    if (!state.masterGain) {
      state.masterGain = state.ctx.createGain();
      state.masterGain.gain.value = 1;
      state.masterGain.connect(state.ctx.destination);
    }

    state.ready = state.ctx.state === "running";
    emitChange();

    if (state.ready) {
      removeGestureListeners();
    }

    return state.ready;
  } catch {
    return false;
  }
}

// ── Auto-activation on first user gesture ─────────────────────────────────

let gestureListenersInstalled = false;

function onFirstGesture() {
  void activateAudio();
}

function installGestureListeners() {
  if (gestureListenersInstalled || typeof window === "undefined") return;
  gestureListenersInstalled = true;
  const opts = { once: false, capture: true, passive: true } as const;
  window.addEventListener("click", onFirstGesture, opts);
  window.addEventListener("keydown", onFirstGesture, opts);
  window.addEventListener("touchstart", onFirstGesture, opts);
}

function removeGestureListeners() {
  if (!gestureListenersInstalled || typeof window === "undefined") return;
  window.removeEventListener("click", onFirstGesture, true);
  window.removeEventListener("keydown", onFirstGesture, true);
  window.removeEventListener("touchstart", onFirstGesture, true);
  gestureListenersInstalled = false;
}

if (typeof window !== "undefined") {
  void activateAudio().then((ok) => {
    if (!ok) {
      installGestureListeners();
    }
  });

  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    void Notification.requestPermission();
  }
}

// ── Sound patterns ────────────────────────────────────────────────────────

function playRingingArpeggio() {
  const ctx = state.ctx;
  const master = state.masterGain;
  if (!ctx || !master || ctx.state !== "running") return;

  const notes = [523, 659, 784, 1047]; // C5 E5 G5 C6
  const noteDuration = 0.14;
  const volume = 0.18;
  const now = ctx.currentTime;

  notes.forEach((freq, i) => {
    const start = now + i * noteDuration;
    const peak = start + 0.025;
    const end = start + noteDuration;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, peak);
    gain.gain.exponentialRampToValueAtTime(0.001, end);

    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(end + 0.02);
  });
}

/** Sirène critique — deux tons alternés (urgence maximale) */
function playCriticalSiren() {
  const ctx = state.ctx;
  const master = state.masterGain;
  if (!ctx || !master || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const tones = [880, 660, 880, 660];
  const toneDuration = 0.15;
  const volume = 0.22;

  tones.forEach((freq, i) => {
    const start = now + i * toneDuration;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + toneDuration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + toneDuration + 0.02);
  });
}

/** Bip rapide haute priorité */
function playHighPriorityBeep() {
  const ctx = state.ctx;
  const master = state.masterGain;
  if (!ctx || !master || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const beeps = [740, 740, 740];
  const gap = 0.12;
  const volume = 0.15;

  beeps.forEach((freq, i) => {
    const start = now + i * gap;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.08);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + 0.1);
  });
}

function playDialBip() {
  const ctx = state.ctx;
  const master = state.masterGain;
  if (!ctx || !master || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(440, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.3);
}

/** Tonalité douce hôpital — deux notes sine descendantes */
function playHospitalTone() {
  const ctx = state.ctx;
  const master = state.masterGain;
  if (!ctx || !master || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const notes = [800, 600];
  const noteDuration = 0.3;
  const volume = 0.1;

  notes.forEach((freq, i) => {
    const start = now + i * (noteDuration + 0.05);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, start + noteDuration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + noteDuration + 0.02);
  });
}

function playNotificationPing() {
  const ctx = state.ctx;
  const master = state.masterGain;
  if (!ctx || !master || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(1200, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.32);
}

// ── Loop management ───────────────────────────────────────────────────────

function stopRingingLoop() {
  if (state.ringingIntervalId !== null) {
    window.clearInterval(state.ringingIntervalId);
    state.ringingIntervalId = null;
  }
}

function stopDialLoop() {
  if (state.dialIntervalId !== null) {
    window.clearInterval(state.dialIntervalId);
    state.dialIntervalId = null;
  }
}

// ── Browser Notification ──────────────────────────────────────────────────

function sendBrowserNotification(title: string, body: string) {
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "granted") {
    new Notification(title, { body, icon: "/placeholder.svg", tag: "call-alert" });
  } else if (Notification.permission !== "denied") {
    void Notification.requestPermission();
  }
}

// ── Ring arbitration ──────────────────────────────────────────────────────

function resolveRingPattern(priority?: CallPriority, callerRole?: string): RingPattern {
  if (callerRole) {
    switch (callerRole) {
      case "citoyen":
        return {
          play: playCriticalSiren,
          interval: 1200,
          notificationTitle: "🚨 APPEL CRITIQUE",
          notificationBody: "Un appel citoyen critique attend une réponse !",
          rank: 0,
        };
      case "secouriste":
      case "volontaire":
        return {
          play: playHighPriorityBeep,
          interval: 1800,
          notificationTitle: "📟 Appel urgent",
          notificationBody: "Un appel terrain urgent attend une réponse.",
          rank: 1,
        };
      case "hopital":
        return {
          play: playHospitalTone,
          interval: 2500,
          notificationTitle: "🏥 Appel hôpital",
          notificationBody: "Un appel hôpital attend une réponse.",
          rank: 2,
        };
      default:
        return {
          play: playRingingArpeggio,
          interval: 2000,
          notificationTitle: "📞 Appel entrant",
          notificationBody: "Un nouvel appel est en attente.",
          rank: 3,
        };
    }
  }

  if (priority === "critical") {
    return {
      play: playCriticalSiren,
      interval: 1200,
      notificationTitle: "🚨 APPEL CRITIQUE",
      notificationBody: "Un appel de priorité critique attend une réponse !",
      rank: 0,
    };
  }

  if (priority === "high") {
    return {
      play: playHighPriorityBeep,
      interval: 1800,
      notificationTitle: "📟 Appel urgent",
      notificationBody: "Un appel urgent attend une réponse.",
      rank: 1,
    };
  }

  return {
    play: playRingingArpeggio,
    interval: 2000,
    notificationTitle: "📞 Appel entrant",
    notificationBody: "Un nouvel appel est en attente dans la file.",
    rank: priority === "low" ? 3 : 2,
  };
}

function getMostUrgentRingRequest(): RingRequest | null {
  let best: RingRequest | null = null;
  let bestRank = Number.POSITIVE_INFINITY;

  for (const request of activeRingRequests.values()) {
    const rank = resolveRingPattern(request.priority, request.callerRole).rank;
    if (!best || rank < bestRank || (rank === bestRank && request.updatedAt > best.updatedAt)) {
      best = request;
      bestRank = rank;
    }
  }

  return best;
}

async function syncRingingLoop() {
  stopRingingLoop();

  const pendingRequest = getMostUrgentRingRequest();
  if (!pendingRequest) return;

  if (!state.ready) {
    const ok = await activateAudio();
    if (!ok) return;
  }

  const activeRequest = getMostUrgentRingRequest();
  if (!activeRequest) return;

  const pattern = resolveRingPattern(activeRequest.priority, activeRequest.callerRole);
  pattern.play();

  state.ringingIntervalId = window.setInterval(() => {
    const currentRequest = getMostUrgentRingRequest();
    if (!currentRequest) {
      stopRingingLoop();
      return;
    }

    if (!state.ctx || state.ctx.state !== "running") {
      void activateAudio();
      return;
    }

    resolveRingPattern(currentRequest.priority, currentRequest.callerRole).play();
  }, pattern.interval);
}

async function startRingingForSource(sourceId: string, priority?: CallPriority, callerRole?: string) {
  const wasIdle = activeRingRequests.size === 0;
  activeRingRequests.set(sourceId, {
    priority,
    callerRole,
    updatedAt: Date.now(),
  });

  await syncRingingLoop();

  if (wasIdle && typeof document !== "undefined" && document.hidden) {
    const pattern = resolveRingPattern(priority, callerRole);
    sendBrowserNotification(pattern.notificationTitle, pattern.notificationBody);
  }
}

function stopRingingForSource(sourceId: string) {
  if (!activeRingRequests.has(sourceId)) return;
  activeRingRequests.delete(sourceId);
  void syncRingingLoop();
}

// ── Hook ──────────────────────────────────────────────────────────────────

export function useCallSound() {
  const isAudioReady = useSyncExternalStore(subscribe, getSnapshot, () => false);
  const ringSourceIdRef = useRef(`ring-source-${nextRingSourceId++}`);

  useEffect(() => {
    return () => {
      stopRingingForSource(ringSourceIdRef.current);
    };
  }, []);

  const startRinging = useCallback(async (priority?: CallPriority, callerRole?: string) => {
    await startRingingForSource(ringSourceIdRef.current, priority, callerRole);
  }, []);

  const stopRinging = useCallback(() => {
    stopRingingForSource(ringSourceIdRef.current);
  }, []);

  const startDialTone = useCallback(async () => {
    if (!state.ready) {
      const ok = await activateAudio();
      if (!ok) return;
    }
    stopDialLoop();
    playDialBip();
    state.dialIntervalId = window.setInterval(() => {
      if (!state.ctx || state.ctx.state !== "running") return;
      playDialBip();
    }, 3000);
  }, []);

  const stopDialTone = useCallback(() => {
    stopDialLoop();
  }, []);

  const playNotification = useCallback(async () => {
    if (!state.ready) {
      const ok = await activateAudio();
      if (!ok) return;
    }
    playNotificationPing();
  }, []);

  return {
    isAudioReady,
    startRinging,
    stopRinging,
    startDialTone,
    stopDialTone,
    playNotification,
  };
}
