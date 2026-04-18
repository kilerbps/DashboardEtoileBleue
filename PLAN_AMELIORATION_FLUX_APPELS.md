# 📞 Plan d'Amélioration du Flux d'Appels — Architecture Unifiée 911

> **Date :** 15 avril 2026  
> **Objectif :** Revoir l'intégralité du cycle de vie des appels pour créer une expérience type 911 unifiée, couvrant les appels Agora (mobile) ET PBX/SIP (téléphone fixe/GSM)

---

## 1. Vue d'Ensemble — Flux Actuel vs Flux Cible

### 1.1 Flux Actuel (fragmenté)

```
┌─────────────────────────────────────────────────────────────────┐
│                        FLUX AGORA (Mobile)                      │
│                                                                 │
│  Citoyen App → call_history (ringing) → incident → call_queue   │
│       → GlobalIncomingCallsTerminal → Claim atomique → Agora    │
│       → useMultiCall → FullscreenCallPanel → Enregistrement     │
│       → Historique ✅ → Transcription ✅ → Dispatch ✅          │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                        FLUX SIP/PBX (Téléphone)                 │
│                                                                 │
│  Citoyen Tél → PBX Grandstream → WSS → SipContext (onInvite)   │
│       → SipIncomingCallOverlay → Accepter/Refuser               │
│       → Appel WebRTC direct → Raccrocher                        │
│       → PAS d'historique ❌ → PAS d'enregistrement ❌           │
│       → PAS d'incident ❌ → PAS de dispatch ❌                  │
│       → PAS de transcription ❌ → PAS de claim ❌               │
└─────────────────────────────────────────────────────────────────┘
```

### 1.2 Flux Cible (unifié)

```
┌─────────────────────────────────────────────────────────────────┐
│                     FLUX UNIFIÉ ÉTOILE BLEUE                    │
│                                                                 │
│  ┌──────────┐    ┌──────────┐                                   │
│  │ App Mob.  │    │ Tél/GSM  │                                   │
│  │  (Agora)  │    │  (PBX)   │                                   │
│  └────┬─────┘    └────┬─────┘                                   │
│       │               │                                          │
│       ▼               ▼                                          │
│  ┌─────────────────────────────────┐                             │
│  │      COUCHE D'INGESTION         │                             │
│  │  call_history + incident +      │                             │
│  │  call_queue (automatique)       │                             │
│  │  + recherche numéro connu       │                             │
│  └──────────────┬──────────────────┘                             │
│                 │                                                 │
│                 ▼                                                 │
│  ┌─────────────────────────────────┐                             │
│  │    DISTRIBUTION INTELLIGENTE     │                             │
│  │  GlobalIncomingCallsTerminal    │                             │
│  │  Sonnerie + Notification Stack  │                             │
│  │  Claim atomique (RPC)           │                             │
│  └──────────────┬──────────────────┘                             │
│                 │                                                 │
│           ┌─────┴─────┐                                          │
│           ▼           ▼                                          │
│     ┌──────────┐ ┌──────────┐                                   │
│     │  Agora   │ │   SIP    │                                   │
│     │  Client  │ │  Accept  │                                   │
│     └────┬─────┘ └────┬─────┘                                   │
│          │            │                                          │
│          ▼            ▼                                          │
│  ┌─────────────────────────────────┐                             │
│  │     SERVICES TRANSVERSAUX       │                             │
│  │  Enregistrement (Cloud/Local)   │                             │
│  │  Transcription (ElevenLabs)     │                             │
│  │  Historique (call_history)      │                             │
│  │  Dispatch (incidents)           │                             │
│  └─────────────────────────────────┘                             │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Cycle de Vie Unifié d'un Appel

### 2.1 Entrée — Détection de l'appel

| Étape | Agora (Mobile) | PBX/SIP (Téléphone) |
|-------|---------------|-------------------|
| Signal | `call_history` INSERT (status=ringing) via app mobile | `onInvite` SIP dans SipContext |
| Incident | Créé par l'app mobile avant l'appel | **À CRÉER** par le dashboard à la réception |
| call_queue | Créé par trigger `on_incident_created` | **Même trigger** — passe par l'incident |
| Recherche | `citizen_id` connu via l'app | **À IMPLÉMENTER** — recherche par numéro |

### 2.2 Distribution — Notification des opérateurs

| Étape | Actuel | Cible |
|-------|--------|-------|
| Sonnerie | SOS → sonnerie prioritaire / SIP → sonnerie fixe séparée | Unifiée dans `IncomingCallsNotificationStack` avec badge source |
| Affichage | SOS → NotificationStack / SIP → Overlay bloquant | Tout dans `NotificationStack` — non-bloquant |
| Filtrage | SOS → `displayQueue` filtré / SIP → aucun filtrage | Tout via `displayQueue` |
| Prise en charge | SOS → `claim_incoming_call` RPC / SIP → aucun claim | Tout via `claim_incoming_call` RPC |

### 2.3 Connexion Audio

| Étape | Agora | PBX/SIP |
|-------|-------|---------|
| Join | `client.join(channelName)` | `invitation.accept()` |
| Audio | Pistes Agora (`createMicrophoneAudioTrack`) | WebRTC natif via sip.js |
| État | `useMultiCall` lignes | `SipContext` activeCall |
| **Cible** | Compteur unifié — max 3 appels total (Agora + SIP combinés) |

### 2.4 En cours d'appel

| Service | Agora | PBX/SIP Actuel | PBX/SIP Cible |
|---------|-------|---------------|---------------|
| Durée | Timer synced `answered_at` | Timer local `callDuration` | Timer synced via `call_history.answered_at` |
| Mute | `audioTrack.setEnabled()` | **Non implémenté** | Mute SIP via `session.dtmf` ou mute local |
| Hold | `audioTrack.setEnabled(false)` | **Non implémenté** | SIP `session.hold()` |
| Enregistrement | Agora Cloud Recording | ❌ Rien | MediaRecorder navigateur |
| Transcription | ElevenLabs Scribe | ❌ Rien | ElevenLabs via MediaStream SIP |
| Transfert | `call_transfers` table | ❌ Rien | SIP `session.refer()` ou via call_transfers |
| Dispatch | Via incidents | ❌ Rien | Via incident créé à l'entrée |
| `is_on_call` | ✅ Mis à jour | ❌ Non | ✅ À implémenter |

### 2.5 Fin d'appel

| Étape | Agora | PBX/SIP Actuel | PBX/SIP Cible |
|-------|-------|---------------|---------------|
| Détection | `user-left` + Realtime | `SessionState.Terminated` | Idem + update call_history |
| call_history | ✅ `completed/missed` | ❌ Rien | ✅ `completed/missed` |
| call_queue | ✅ Via trigger | ❌ Rien | ✅ Même trigger |
| incident | ✅ Via trigger | ❌ Rien | ✅ Même trigger |
| Enregistrement | ✅ Stop + sauvegarde | ❌ Rien | ✅ MediaRecorder stop + upload |
| `is_on_call` | ✅ Reset | ❌ Non | ✅ Reset |

---

## 3. Modifications Techniques Détaillées

### 3.1 SipContext — Nouveau flux `onInvite`

```typescript
// AVANT (actuel)
onInvite: (invitation) => {
  const callInfo = { id, callerNumber, callerDisplay, session: invitation };
  watchSession(invitation, callInfo);
  setIncomingCall(callInfo);  // → affiche SipIncomingCallOverlay
}

// APRÈS (cible)
onInvite: async (invitation) => {
  // 1. Rechercher le numéro dans la base
  const knownCaller = await lookupCallerByPhone(callerNumber);
  
  // 2. Créer un incident + call_history
  const channelName = `pbx-${Date.now()}-${callerNumber}`;
  const { data: callRecord } = await supabase.from("call_history").insert({
    channel_name: channelName,
    caller_name: knownCaller?.name || callerDisplay,
    caller_phone: callerNumber,
    citizen_id: knownCaller?.citizen_id || null,
    call_type: "incoming",
    status: "ringing",
    role: "pbx",
  }).select().single();
  
  // 3. Créer l'incident → trigger auto-crée call_queue
  await supabase.from("incidents").insert({
    reference: channelName,
    title: `Appel PBX — ${knownCaller?.name || callerDisplay}`,
    type: "appel_telephonique",
    caller_name: knownCaller?.name || callerDisplay,
    caller_phone: callerNumber,
    citizen_id: knownCaller?.citizen_id || null,
    priority: "medium",
  });
  
  // 4. Stocker la session SIP pour répondre plus tard (via claim)
  pendingSipSessions.set(channelName, { invitation, callInfo });
  
  // 5. NE PAS afficher SipIncomingCallOverlay — l'appel apparaît
  //    dans GlobalIncomingCallsTerminal via call_queue
}
```

### 3.2 GlobalIncomingCallsTerminal — Support PBX

```typescript
// Dans handleAnswerSOS — détecter si c'est un appel PBX
const handleAnswerSOS = async (entry: QueueEntry) => {
  const claimed = await attemptAtomicClaim(entry);
  if (!claimed) return;
  
  // Vérifier si c'est un appel PBX (channel_name commence par "pbx-")
  if (entry.channel_name.startsWith("pbx-")) {
    // Récupérer la session SIP en attente
    const sipSession = pendingSipSessions.get(entry.channel_name);
    if (sipSession) {
      // Accepter l'appel SIP
      await sipSession.invitation.accept({...});
      // Mettre à jour call_history
      await supabase.from("call_history").update({
        status: "active",
        answered_at: new Date().toISOString(),
        operator_id: operatorId,
      }).eq("channel_name", entry.channel_name);
    }
  } else {
    // Flux Agora existant
    dispatchPendingEvent("sos", payload);
  }
};
```

### 3.3 Enregistrement automatique PBX

```typescript
// Nouveau hook: useSipRecording
function useSipRecording() {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  
  const startRecording = (localStream: MediaStream, remoteStream: MediaStream) => {
    const ctx = new AudioContext();
    const local = ctx.createMediaStreamSource(localStream);
    const remote = ctx.createMediaStreamSource(remoteStream);
    const dest = ctx.createMediaStreamDestination();
    local.connect(dest);
    remote.connect(dest);
    
    const recorder = new MediaRecorder(dest.stream, {
      mimeType: "audio/webm;codecs=opus"
    });
    chunksRef.current = [];
    recorder.ondataavailable = (e) => chunksRef.current.push(e.data);
    recorder.start(1000); // Chunk every 1s
    recorderRef.current = recorder;
  };
  
  const stopRecording = async (callId: string, channelName: string) => {
    if (!recorderRef.current) return;
    
    return new Promise<string>((resolve) => {
      recorderRef.current!.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        
        // Upload to Supabase Storage
        const path = `pbx-recordings/${channelName}/${Date.now()}.webm`;
        await supabase.storage.from("incidents").upload(path, blob);
        
        const { data: { publicUrl } } = supabase.storage
          .from("incidents")
          .getPublicUrl(path);
        
        // Save to call_recordings
        await supabase.from("call_recordings").insert({
          call_id: callId,
          file_url: publicUrl,
          file_type: "audio",
          duration_seconds: Math.floor(blob.size / 16000), // Approximation
          channel_name: channelName,
        });
        
        resolve(publicUrl);
      };
      recorderRef.current!.stop();
    });
  };
  
  return { startRecording, stopRecording };
}
```

---

## 4. Anti-Doublon — Disparition Immédiate des Appels Pris

### 4.1 Problème Actuel
Quand l'opérateur A prend un appel, l'opérateur B le voit encore pendant 0-10s (latence Realtime + polling).

### 4.2 Solution Multi-Couches

```
Couche 1 — Optimiste (instantané)
  L'opérateur qui claim envoie un CustomEvent "terminated-channel"
  → Les autres onglets du MÊME navigateur réagissent immédiatement

Couche 2 — Realtime (< 500ms)  
  Le RPC claim_incoming_call met à jour call_queue.status = "answered"
  → Le listener Realtime sur call_queue UPDATE dans GlobalIncomingCallsTerminal
  → Ajoute le channel_name à terminatedChannelsMap
  → displayQueue est filtré instantanément

Couche 3 — Polling filet de sécurité (5s)
  Réduire refetchInterval de 10s à 5s dans useCallQueue
  → Garantit la convergence même si Realtime lag

Couche 4 — Sécurité backend
  Le RPC claim_incoming_call est atomique (transaction)
  → Un seul opérateur peut claim — le deuxième reçoit "already_taken"
  → L'UI affiche "Cet appel a déjà été pris"
```

### 4.3 Diagramme de Séquence — Claim Concurrent

```
Opérateur A                    Serveur (RPC)                   Opérateur B
     │                              │                               │
     │─── claim_incoming_call ──────▶│                               │
     │                              │◀── claim_incoming_call ───────│
     │                              │                               │
     │                         ┌────┴────┐                          │
     │                         │ ATOMIQUE │                          │
     │                         │ A gagne  │                          │
     │                         └────┬────┘                          │
     │                              │                               │
     │◀── success: true ────────────│── success: false ────────────▶│
     │                              │   ("already_taken")           │
     │                              │                               │
     │  accept() SIP/Agora         │         toast warning          │
     │                              │                               │
     │                         Realtime UPDATE                      │
     │                         call_queue.status                    │
     │                         = "answered"                         │
     │                              │                               │
     │                              │──────────────────────────────▶│
     │                              │   displayQueue filtré          │
     │                              │   appel disparaît              │
```

---

## 5. Gestion Multi-Appels Unifiée

### 5.1 État Actuel
- `useMultiCall` : gère 3 lignes Agora max
- `SipContext` : gère 1 appel SIP indépendant
- Aucune coordination entre les deux

### 5.2 État Cible — Compteur Unifié

```typescript
// Nouveau: useUnifiedCallCapacity
function useUnifiedCallCapacity() {
  const { lines } = useMultiCall();       // Lignes Agora actives
  const { activeCall } = useSip();        // Appel SIP actif
  
  const totalActive = lines.length + (activeCall ? 1 : 0);
  const hasCapacity = totalActive < MAX_TOTAL_LINES; // MAX_TOTAL_LINES = 3
  const isOnCall = totalActive > 0;
  
  return { totalActive, hasCapacity, isOnCall };
}
```

### 5.3 Blocage Intelligent
- Si `totalActive >= 3` → nouvel appel (SOS ou PBX) est rejeté avec notification
- Si opérateur est en appel PBX → les nouveaux SOS s'affichent mais avec "Occupé (1/3 lignes)"
- Si opérateur est en 2 appels Agora + 1 PBX → capacité atteinte

---

## 6. Historique Unifié

### 6.1 Enrichissement de CallHistoryModule

```typescript
// Ajouter le type "pbx" dans les filtres
const typeConfig = {
  incoming: { label: "Entrant (Mobile)", icon: PhoneIncoming },
  outgoing: { label: "Sortant", icon: PhoneOutgoing },
  internal: { label: "Interne", icon: Phone },
  pbx: { label: "PBX/Téléphone", icon: Headphones },  // NOUVEAU
};
```

### 6.2 Distinction Visuelle dans la Liste

```
┌──────────────────────────────────────────────────────────────┐
│ 📱 14:23  SOS — Jean Mbeki       +243 812 345 678   2:45  ✅│
│ ☎️ 14:18  PBX — +243 971 289 828                    1:12  ✅│
│ 🔄 14:15  Interne — Op. Kalala                      0:30  ✅│
│ 📱 14:10  SOS — Marie Landu      +243 899 111 222   ─    ❌│
└──────────────────────────────────────────────────────────────┘
```

### 6.3 Détail Enrichi pour les Appels PBX
- Si le numéro est connu → afficher le dossier citoyen
- Si un incident a été créé → afficher les dispatches associés
- Si un enregistrement existe → bouton lecture
- Si une transcription existe → affichage inline

---

## 7. Métriques et Monitoring

### 7.1 KPIs Unifiés (KPIStrip)
- **Appels total** : Agora + PBX
- **Taux de réponse** : (répondus / total) × 100
- **Temps moyen d'attente** : durée entre `started_at` et `answered_at`
- **Appels PBX vs Mobile** : répartition pie chart

### 7.2 Alertes Admin
- Déconnexion SIP > 30s → notification admin
- File d'attente > 5 appels → alerte critique
- Opérateur en appel > 15 min → alerte superviseur

---

## 8. Matrice de Compatibilité

| Fonctionnalité | Agora (Mobile) | PBX/SIP | Notes |
|---------------|:-:|:-:|-------|
| Détection appel | ✅ | ✅ (après Phase 4) | Via incident + call_queue |
| Distribution | ✅ | ✅ (après Phase 4) | Même GlobalIncomingCallsTerminal |
| Claim atomique | ✅ | ✅ (après Phase 4) | Même RPC `claim_incoming_call` |
| Sonnerie | ✅ | ✅ (après Phase 7) | Sonneries distinctives |
| Historique | ✅ | ✅ (après Phase 4) | Table `call_history` unifiée |
| Enregistrement | ✅ Cloud | ✅ Local (après Phase 5) | MediaRecorder + Storage |
| Transcription | ✅ | ⏳ (Phase 8.2) | Nécessite bridge audio |
| Dispatch | ✅ | ✅ (après Phase 4) | Via incident unifié |
| Transfert | ✅ | ⏳ (Phase 6) | SIP REFER ou via DB |
| Vidéo | ✅ | ❌ | PBX audio-only |
| Mute/Hold | ✅ | ✅ (après Phase 6) | Via sip.js session API |
| Statut opérateur | ✅ | ✅ (après Phase 6) | `is_on_call` unifié |

---

## 9. Risques et Mitigations

| Risque | Probabilité | Impact | Mitigation |
|--------|:-:|:-:|-----------|
| PBX rejette le re-REGISTER trop fréquent | Moyenne | Haute | Respecter `expires` du PBX, ne pas forcer |
| MediaRecorder non supporté (Safari ancien) | Faible | Moyenne | Fallback côté PBX (Grandstream Recording) |
| Latence Realtime > 2s | Moyenne | Haute | Polling 5s + optimistic UI |
| Double appel PBX si ring group + dashboard | Haute | Haute | Claim atomique avant `invitation.accept()` |
| Transition en cours : SIP overlay + queue coexistent | Certaine | Faible | Feature flag pour basculer progressivement |

---

## 10. Plan de Migration (sans casser l'existant)

### Étape 1 : Feature flag `USE_UNIFIED_PBX_FLOW`
- `false` (défaut) : comportement actuel (SipIncomingCallOverlay)
- `true` : nouveau flux (incident → call_queue → claim → accept SIP)
- Permet un rollback instantané

### Étape 2 : Implémentation progressive
1. Stabilité SIP (reconnexion) — aucun impact sur le flux
2. call_history pour PBX — ajout sans conflit
3. Incident pour PBX — ajout sans conflit
4. Feature flag ON → nouveau flux de distribution
5. Suppression de SipIncomingCallOverlay → remplacement par NotificationStack
6. Enregistrement automatique PBX
7. Suppression du feature flag

### Étape 3 : Tests de validation
- [ ] Un appel PBX arrive → apparaît dans la notification stack de TOUS les opérateurs
- [ ] Opérateur A prend l'appel → disparaît immédiatement chez B et C
- [ ] L'appel PBX apparaît dans l'historique avec durée et enregistrement
- [ ] Le numéro connu affiche le nom du citoyen
- [ ] La déconnexion SIP se reconnecte automatiquement
- [ ] Une mauvaise config SIP affiche un message d'erreur clair
- [ ] Un opérateur en appel Agora reçoit une notification PBX non-bloquante
- [ ] Le compteur de capacité (3 max) inclut les appels PBX
- [ ] L'admin peut voir le journal SIP et les métriques PBX
