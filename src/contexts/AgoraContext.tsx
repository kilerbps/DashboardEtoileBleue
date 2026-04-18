/**
 * AgoraContext — Partage l'état Agora entre tous les composants d'appels
 */

import { createContext, useContext, type ReactNode } from "react";
import { useAgora, type AgoraState, type AgoraControls } from "@/hooks/useAgora";

interface AgoraContextType {
  state: AgoraState;
  controls: AgoraControls;
}

const AgoraContext = createContext<AgoraContextType | null>(null);

export function AgoraProvider({ children }: { children: ReactNode }) {
  const [state, controls] = useAgora();
  return (
    <AgoraContext.Provider value={{ state, controls }}>
      {children}
    </AgoraContext.Provider>
  );
}

export function useAgoraContext() {
  const ctx = useContext(AgoraContext);
  if (!ctx) throw new Error("useAgoraContext must be used within AgoraProvider");
  return ctx;
}
