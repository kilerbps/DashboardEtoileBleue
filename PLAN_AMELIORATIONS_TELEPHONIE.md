# 🟢 Plan d'Améliorations — Téléphonie PBX/SIP & Gestion des Appels

> **Date :** 15 avril 2026  
> **Prérequis :** Lecture de `AUDIT_DEFAUTS_TELEPHONIE.md`  
> **Approche :** Incrémentale — chaque phase est déployable indépendamment sans casser l'existant

---

## Phase 1 — Stabilité de la Connexion SIP (Priorité : CRITIQUE)

### 1.1 Reconnexion automatique avec backoff exponentiel
- **Action :** Implémenter un mécanisme de reconnexion dans `SipContext.tsx` inspiré de celui d'Agora dans `useMultiCall.ts` (L333–369).
- **Détail :**
  - Écouter `ua.transport.stateChange` pour détecter `Disconnected`
  - Sur déconnexion : tenter la reconnexion avec délais 1s → 2s → 4s → 8s → 16s → 30s (max)
  - Sur reconnexion réussie : re-register automatiquement
  - Après 5 échecs consécutifs : passer à `error` et notifier l'opérateur
  - Sur reconnexion : réinitialiser le compteur
- **État UI :** Ajouter l'état `reconnecting` au type `SipRegistrationState`
- **Indicateur :** Badge "Reconnexion (2/5)..." dans la sidebar

### 1.2 Re-registration automatique avant expiration
- **Action :** Configurer la re-registration SIP proactive
- **Détail :**
  - Le `Registerer` de sip.js gère normalement le re-register automatique si le transport est vivant
  - Le problème est que le transport meurt sans être détecté
  - Ajouter un timer de vérification à `(expires * 0.8)` = 240s pour forcer un re-register si le state est `Unregistered`
  - Utiliser `registerer.register()` explicitement avant l'expiration

### 1.3 WebSocket keepalive
- **Action :** Activer le double CRLF keepalive de sip.js
- **Détail :**
  ```typescript
  transportOptions: {
    server: config.wssUrl,
    keepAliveInterval: 30, // Envoie un double CRLF toutes les 30s
    keepAliveDebounce: 10,
  }
  ```
- **Fallback :** Si le PBX ne supporte pas le CRLF keepalive, implémenter un OPTIONS ping via `ua.transport.send()`

### 1.4 Monitoring du transport avec états enrichis
- **Action :** Écouter tous les événements transport de sip.js
- **Détail :**
  ```typescript
  ua.transport.onConnect = () => console.log("[SIP] Transport connected");
  ua.transport.onDisconnect = (error) => {
    console.error("[SIP] Transport disconnected:", error);
    setRegistrationState("reconnecting");
    startReconnection();
  };
  ```

---

## Phase 2 — Gestion des Erreurs Intelligente (Priorité : HAUTE)

### 2.1 Classification des erreurs SIP
- **Action :** Créer un système de classification d'erreurs avec messages utilisateur
- **Détail :**
  | Code SIP | Signification | Message utilisateur |
  |----------|--------------|-------------------|
  | 401/403 | Auth failed | "Mot de passe ou extension incorrect" |
  | 404 | Not found | "Extension SIP introuvable sur le PBX" |
  | 408 | Timeout | "PBX injoignable — vérifiez l'adresse IP" |
  | 480 | Unavailable | "Extension temporairement indisponible" |
  | 503 | Service error | "PBX surchargé ou en maintenance" |
  | WSS error | Transport | "Connexion WebSocket refusée — vérifiez le certificat SSL" |
- **UI :** Afficher le message dans un toast ET dans le `SipConfigPanel` sous la config

### 2.2 Validation des champs de configuration
- **Action :** Ajouter une validation stricte dans `SipConfigPanel`
- **Règles :**
  - URL WSS : doit matcher `wss://[host]:[port]/ws` (regex)
  - Domaine SIP : IP valide ou FQDN
  - Extension : numérique, 3-6 chiffres
  - Mot de passe : non vide, min 4 caractères
- **UX :** Désactiver le bouton "Enregistrer" si la validation échoue, afficher les erreurs inline

### 2.3 Test de connexion avant activation
- **Action :** Ajouter un bouton "Tester la connexion" dans `SipConfigPanel`
- **Détail :**
  - Tenter une connexion WebSocket vers l'URL WSS (sans SIP)
  - Si OK → tester un REGISTER avec timeout de 5s
  - Afficher le résultat : ✅ "Connexion OK" / ❌ "Erreur : [détail]"
  - Ne pas activer le toggle tant que le test n'a pas réussi au moins une fois

### 2.4 Logs SIP accessibles dans l'UI
- **Action :** Créer un mini-journal SIP visible dans la config
- **Détail :** Buffer circulaire des 50 derniers événements SIP (connexion, déconnexion, erreur, appel entrant, répondu, rejeté) avec horodatage
- **UI :** Section dépliable "Journal SIP" dans `SipConfigPanel`

---

## Phase 3 — Permissions et Architecture SIP (Priorité : HAUTE)

### 3.1 Config SIP centralisée en base de données
- **Action :** Créer une table `sip_config` (ou stocker dans une table `system_settings`)
- **Schéma :**
  ```sql
  CREATE TABLE public.sip_config (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wss_url text NOT NULL,
    sip_domain text NOT NULL,
    extension text NOT NULL,
    password_encrypted text NOT NULL,  -- Chiffré avec clé serveur
    enabled boolean DEFAULT false,
    auto_record boolean DEFAULT true,
    ring_all_operators boolean DEFAULT true,
    created_by uuid REFERENCES auth.users(id),
    updated_at timestamptz DEFAULT now()
  );
  ```
- **RLS :** Lecture par `call_center`, `admin`, `superviseur` ; écriture par `admin` uniquement
- **Impact :** Tous les postes opérateurs utilisent la même config, modifiable uniquement par l'admin

### 3.2 SipProvider conditionnel par rôle
- **Action :** Ne monter `SipProvider` que dans `ProtectedRoute` et uniquement si le rôle est `call_center`, `admin`, ou `superviseur`
- **Détail :**
  ```tsx
  // Dans ProtectedRoute
  const shouldLoadSip = ['call_center', 'admin', 'superviseur'].includes(operator?.role);
  
  return shouldLoadSip ? (
    <SipProvider>
      <SipIncomingCallOverlay />
      {children}
    </SipProvider>
  ) : children;
  ```

### 3.3 Extension SIP unique → Diffusion multi-opérateurs
- **Stratégie A (recommandée) :** Le PBX utilise un **Ring Group** ou **Call Queue** côté Grandstream UCM qui sonne simultanément toutes les extensions. Chaque poste opérateur a sa propre extension SIP. Le PBX gère la distribution.
- **Stratégie B :** Une seule extension SIP configurée → le dashboard crée un `incident` + `call_queue` entry quand l'appel PBX arrive → tous les opérateurs voient l'appel → claim atomique → l'opérateur qui claim rejoint l'audio via le flux SIP existant.
- **Recommandation :** Stratégie A pour la simplicité, Stratégie B pour la cohérence avec le flux Agora.

---

## Phase 4 — Unification des Appels PBX dans le Flux Principal (Priorité : CRITIQUE)

### 4.1 Créer un call_history pour chaque appel PBX
- **Action :** Dans `onInvite` de SipContext, insérer automatiquement un record dans `call_history`
- **Détail :**
  ```typescript
  // Dans le handler onInvite
  const { data: callRecord } = await supabase.from("call_history").insert({
    channel_name: `sip-${Date.now()}-${callerNumber}`,
    caller_name: callerDisplay,
    caller_phone: callerNumber,
    call_type: "incoming",
    status: "ringing",
    started_at: new Date().toISOString(),
    has_video: false,
    role: "pbx",  // Nouveau champ ou convention pour identifier les appels PBX
  }).select().single();
  ```
- **Sur réponse :** Mettre à jour `status: "active"`, `answered_at`, `operator_id`
- **Sur raccrochage :** Mettre à jour `status: "completed"`, `ended_at`, `duration_seconds`
- **Sur rejet :** Mettre à jour `status: "missed"`, `ended_at`, `ended_by: "operator_rejected"`

### 4.2 Créer un incident pour chaque appel PBX
- **Action :** Quand un appel PBX arrive, créer un incident minimal
- **Détail :**
  ```typescript
  const { data: incident } = await supabase.from("incidents").insert({
    reference: channelName,
    title: `Appel PBX — ${callerDisplay}`,
    type: "appel_telephonique",
    caller_name: callerDisplay,
    caller_phone: callerNumber,
    status: "new",
    priority: "medium",
  }).select().single();
  ```
- **Automatisme :** Le trigger `on_incident_created` crée automatiquement l'entrée `call_queue` → distribution aux opérateurs

### 4.3 Recherche du numéro appelant dans la base
- **Action :** Avant de créer l'incident, chercher le numéro dans `users_directory` et les données citoyens
- **Détail :**
  ```typescript
  // Chercher par numéro de téléphone
  const { data: knownUser } = await supabase
    .from("users_directory")
    .select("id, first_name, last_name, role, auth_user_id")
    .eq("phone", callerNumber)
    .maybeSingle();
  
  // Si trouvé, enrichir l'incident avec citizen_id, caller_name, etc.
  ```
- **UI :** Afficher un badge "Connu" ou "Nouveau" sur l'overlay d'appel PBX

### 4.4 Claim atomique pour les appels PBX
- **Action :** Réutiliser le RPC `claim_incoming_call` existant pour les appels PBX
- **Flux :**
  1. Appel PBX arrive → incident + call_queue créés
  2. Tous les opérateurs voient l'appel dans la notification stack
  3. L'opérateur qui clique "Décrocher" → `claim_incoming_call(channel_name)` 
  4. Si claim réussi → le SIP `invitation.accept()` est appelé
  5. Les autres opérateurs voient l'appel disparaître via Realtime

### 4.5 Disparition immédiate des appels pris
- **Action :** Optimiser la propagation Realtime
- **Détail :**
  - Réduire le polling de fallback de 10s à 5s
  - Ajouter un `CustomEvent` optimiste côté client au moment du claim
  - Utiliser le mécanisme `terminated-channel` existant dans GlobalIncomingCallsTerminal
  - S'assurer que le Realtime `call_queue UPDATE` (status → answered) est bien propagé

---

## Phase 5 — Enregistrement des Appels PBX (Priorité : HAUTE)

### 5.1 Enregistrement côté navigateur via MediaRecorder
- **Action :** Capturer l'audio WebRTC de l'appel SIP via `MediaRecorder`
- **Détail :**
  ```typescript
  // Après accept() — combiner local + remote audio
  const localStream = warmStreamRef.current;
  const remoteStream = remoteAudioRef.current.srcObject;
  
  const audioCtx = new AudioContext();
  const localSource = audioCtx.createMediaStreamSource(localStream);
  const remoteSource = audioCtx.createMediaStreamSource(remoteStream);
  const dest = audioCtx.createMediaStreamDestination();
  localSource.connect(dest);
  remoteSource.connect(dest);
  
  const recorder = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus" });
  const chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = async () => {
    const blob = new Blob(chunks, { type: "audio/webm" });
    // Upload vers Supabase Storage puis sauvegarder dans call_recordings
  };
  recorder.start();
  ```
- **Alternative PBX :** Si le Grandstream UCM est configuré pour enregistrer automatiquement, récupérer les fichiers via l'API UCM et les stocker dans Supabase Storage.

### 5.2 Enregistrement automatique configurable
- **Action :** Ajouter un toggle "Enregistrement automatique PBX" dans la config SIP
- **Détail :** Si activé, chaque appel PBX démarre automatiquement un `MediaRecorder` dès que l'appel est établi.
- **Stockage :** Upload vers le bucket `incidents` de Supabase Storage + entrée dans `call_recordings`

### 5.3 Indicateur REC pour les appels PBX
- **Action :** Afficher l'indicateur REC dans la barre d'appel SIP active et dans l'historique

---

## Phase 6 — Résolution des Conflits Agora/SIP (Priorité : MOYENNE)

### 6.1 Statut "en appel" unifié
- **Action :** Mettre à jour `is_on_call` et `active_call_id` dans `users_directory` pour les appels PBX
- **Détail :** 
  - Sur `answerCall` SIP → `is_on_call: true`
  - Sur `hangupCall` SIP ou `SessionState.Terminated` → `is_on_call: false`

### 6.2 Coordination UI Agora/SIP
- **Action :** Remplacer l'overlay fullscreen SIP par une notification intégrée dans `IncomingCallsNotificationStack`
- **Détail :**
  - Ajouter un type `pbx` aux appels gérés par le terminal global
  - L'appel PBX apparaît dans la même pile que les SOS et internes
  - Badge distinctif "PBX" vs "SOS" vs "Interne"
  - Si l'opérateur est en appel Agora, l'appel PBX s'affiche en notification non-bloquante

### 6.3 Compteur de capacité unifié
- **Action :** Intégrer les appels PBX dans le compteur de `useMultiCall`
- **Détail :**
  - Option A : Bridger l'audio SIP vers un canal Agora (complexe, mais unifie tout)
  - Option B : Compter les appels PBX séparément mais les additionner au plafond de 3
  - **Recommandation :** Option B — simple, efficace

---

## Phase 7 — Améliorations UX (Priorité : MOYENNE)

### 7.1 Sonneries distinctives
- **Action :** Ajouter une sonnerie PBX distincte
- **Détail :**
  - SOS / Citoyen : sonnerie urgente (existante)
  - PBX : sonnerie classique téléphone (à créer)
  - Interne : sonnerie courte (existante)

### 7.2 Indicateur de qualité de connexion SIP
- **Action :** Afficher la qualité dans la sidebar
- **Détail :**
  - Latence WebSocket (ping-pong)
  - État ICE (connected/failed)
  - Codec négocié
  - Niveau audio micro

### 7.3 Dashboard de santé PBX pour l'admin
- **Action :** Section dans `SipConfigPanel` (accessible admin uniquement)
- **Contenu :**
  - Nombre d'appels PBX aujourd'hui
  - Taux de réponse
  - Durée moyenne
  - Déconnexions SIP
  - Dernière reconnexion

---

## Phase 8 — Idées Supplémentaires

### 8.1 IVR intelligent côté dashboard
- **Concept :** Quand un appel PBX arrive et qu'aucun opérateur n'est disponible, jouer un message audio automatique ("Veuillez patienter...") via `session.refer()` ou un flux audio pré-enregistré.

### 8.2 Transcription automatique des appels PBX
- **Concept :** Connecter le flux audio SIP à ElevenLabs Scribe (déjà intégré pour Agora) pour transcrire les appels PBX en temps réel.
- **Prérequis :** Capturer le flux audio WebRTC comme `MediaStream` et le passer au module de transcription.

### 8.3 Détection automatique du type d'urgence
- **Concept :** Utiliser l'IA (Gemini/GPT via Lovable AI) pour analyser la transcription en temps réel et détecter le type d'urgence (médical, incendie, agression), auto-remplir le questionnaire SOS.

### 8.4 Fusion Agora + SIP via WebRTC Bridge
- **Concept long terme :** Créer un bridge serveur (Edge Function ou service dédié) qui connecte le flux SIP à un canal Agora. L'opérateur interagit toujours via Agora, le citoyen est sur le téléphone classique. Ceci unifie complètement les deux mondes.
- **Avantage :** Un seul pipeline d'enregistrement, une seule UI, un seul historique.

### 8.5 File d'attente musicale PBX
- **Concept :** Si l'appel PBX est mis en attente, jouer une musique d'attente via un flux audio côté navigateur.

### 8.6 Multi-extensions par opérateur
- **Concept :** Permettre à chaque opérateur d'avoir son extension SIP propre (stockée dans `users_directory`), mappée automatiquement par le PBX.

---

## Ordre d'Exécution Recommandé

| Étape | Phase | Effort | Impact |
|-------|-------|--------|--------|
| 1 | Phase 1 — Reconnexion SIP | 2-3h | ⬆️⬆️⬆️ Stabilité immédiate |
| 2 | Phase 2 — Erreurs intelligentes | 2h | ⬆️⬆️ Débogage facilité |
| 3 | Phase 4.1–4.2 — call_history + incident PBX | 3h | ⬆️⬆️⬆️ Traçabilité |
| 4 | Phase 4.3 — Recherche numéro | 1h | ⬆️ Enrichissement |
| 5 | Phase 4.4–4.5 — Claim atomique + disparition | 2h | ⬆️⬆️⬆️ Anti-doublon |
| 6 | Phase 5 — Enregistrement PBX | 3h | ⬆️⬆️ Compliance |
| 7 | Phase 3 — Config centralisée + permissions | 3h | ⬆️⬆️ Sécurité |
| 8 | Phase 6 — Unification Agora/SIP | 4h | ⬆️⬆️ UX cohérente |
| 9 | Phase 7 — UX polish | 2h | ⬆️ Confort opérateur |
