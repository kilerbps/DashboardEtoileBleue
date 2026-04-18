# 🔴 Audit des Défauts — Téléphonie PBX/SIP & Gestion des Appels

> **Date :** 15 avril 2026  
> **Scope :** SipContext, GlobalIncomingCallsTerminal, useMultiCall, CallHistoryModule, SipIncomingCallOverlay, SipConfigPanel  
> **Objectif :** Identifier chaque défaut technique avant toute modification

---

## 1. Connexion SIP/PBX — Stabilité

### 1.1 Aucune reconnexion automatique SIP
- **Fichier :** `src/contexts/SipContext.tsx` (L405–524)
- **Problème :** Quand le WebSocket se déconnecte (erreur 503, timeout 408, fermeture inattendue visible dans les logs console), le `UserAgent` ne tente **aucune reconnexion**. L'état passe à `unregistered` et reste bloqué. L'utilisateur doit manuellement désactiver/réactiver le toggle SIP pour se reconnecter.
- **Impact :** Perte de connexion fréquente, appels manqués silencieusement.
- **Preuve console :**
  ```
  [SIP] Registerer state → Unregistered
  sip.Transport | WebSocket closed unexpectedly
  sip.Registerer | Registration expired
  sip.Registerer | Failed to register, status code 408
  ```

### 1.2 Expiration du Registerer sans renouvellement
- **Fichier :** `src/contexts/SipContext.tsx` (L472–474)
- **Problème :** Le `Registerer` est créé avec `expires: 300` (5 min) mais aucun mécanisme de re-registration périodique n'est implémenté. Après 5 min, l'enregistrement expire et la connexion est perdue.
- **Impact :** La connexion SIP meurt après 5 minutes d'inactivité. Les logs confirment : `Registration expired`.

### 1.3 Pas de heartbeat/keepalive WebSocket
- **Problème :** Aucun keepalive CRLF ou OPTIONS ping n'est envoyé au PBX pour maintenir la connexion WebSocket active. Les NAT/firewalls intermédiaires coupent les connexions inactives.
- **Impact :** Déconnexions aléatoires selon l'infrastructure réseau.

### 1.4 Pas de monitoring de l'état du transport
- **Problème :** L'événement `onTransportError` du `UserAgent` n'est pas écouté. L'événement `transportStateChange` n'est pas surveillé. La déconnexion du transport WebSocket est invisible pour l'UI.
- **Impact :** L'indicateur de statut peut afficher "Enregistré" alors que le transport est mort.

---

## 2. Gestion des Erreurs SIP

### 2.1 Erreurs de configuration silencieuses
- **Fichier :** `src/contexts/SipContext.tsx` (L497–510)
- **Problème :** Le `.catch()` sur `ua.start()` log seulement `[SIP] Connection error` et passe l'état à `error`. Aucun message utilisateur ne précise la nature de l'erreur (mot de passe incorrect, IP injoignable, certificat refusé, domaine invalide).
- **Impact :** L'opérateur voit "Erreur" sans savoir quoi corriger.

### 2.2 Pas de distinction entre erreurs d'authentification et erreurs réseau
- **Problème :** Un 401 (mauvais mot de passe) et un 503 (serveur indisponible) sont traités de la même façon. L'utilisateur ne sait pas s'il doit corriger sa config ou vérifier le réseau.
- **Impact :** Debugging impossible pour l'admin.

### 2.3 Erreur SDP G726 non remontée clairement
- **Fichier :** `src/contexts/SipContext.tsx` (L76–127)
- **Problème :** Le sanitizer SDP corrige les codecs G726 problématiques, mais si le sanitize échoue quand même (ex: nouveau codec inconnu), l'erreur `setRemoteDescription` est loguée mais l'utilisateur ne voit rien d'actionnable.
- **Preuve console :**
  ```
  [SIP] ❌ Error answering call: OperationError: Failed to execute 'setRemoteDescription' 
  on 'RTCPeerConnection': Failed to parse SessionDescription. 
  a=rtpmap:2 G726-32/8000 Duplicate statically assigned payload type
  ```

### 2.4 Warm mic stream qui expire silencieusement
- **Fichier :** `src/contexts/SipContext.tsx` (L202–217, L336–352)
- **Problème :** Le warm mic stream peut expirer (`readyState === "ended"`) à cause d'un changement de périphérique ou de permissions. La récupération est faite dans `answerCall`, mais si `getUserMedia` échoue à ce moment (permissions refusées), l'appel est perdu sans notification.

---

## 3. Accès et Permissions PBX/SIP

### 3.1 Configuration SIP accessible à tous les rôles
- **Fichier :** `src/components/dashboard/OperationalSidebar.tsx` (L59)
- **Statut :** Partiellement correct — le module `sip-config` est restreint à `roles: ["admin"]` dans la sidebar.
- **Problème résiduel :** La configuration SIP est stockée en `localStorage` (`sip-pbx-config`) et partagée par TOUS les opérateurs sur le même navigateur. Si l'admin configure le SIP, un opérateur `call_center` sur le même poste hérite de la config et reçoit les appels PBX même s'il ne devrait pas.

### 3.2 Pas de centralisation de la config SIP
- **Problème :** La config SIP (WSS URL, domaine, extension, mot de passe) est en `localStorage`, pas en base de données. Si l'admin change la config, les autres postes ne sont pas mis à jour. Chaque poste a sa propre extension SIP indépendante.
- **Impact :** Impossible de gérer un parc de postes opérateurs de manière centralisée.

### 3.3 SipProvider englobe tous les utilisateurs
- **Fichier :** `src/App.tsx` (L123)
- **Problème :** `SipProvider` est monté pour TOUS les utilisateurs authentifiés, y compris les citoyens et secouristes. Le UserAgent SIP tente de se connecter même pour des rôles qui n'ont rien à voir avec la réception d'appels PBX.
- **Impact :** Ressources gaspillées, potentiel de conflits si un citoyen a la config SIP en localStorage.

---

## 4. Distribution des Appels PBX/SIP

### 4.1 Appel PBX non diffusé aux opérateurs call_center
- **Fichier :** `src/contexts/SipContext.tsx` (L449–468)
- **Problème :** Quand un appel SIP arrive (`onInvite`), il est uniquement affiché sur le poste qui exécute le `SipContext` avec la bonne extension SIP. Il n'y a **aucune diffusion** de l'appel PBX vers les autres opérateurs. Le modèle actuel est **1 extension SIP = 1 poste**.
- **Impact :** Si le PBX envoie l'appel à l'extension 1002, seul le poste configuré avec l'extension 1002 le voit. Les autres opérateurs ne sont pas notifiés.

### 4.2 Pas d'intégration avec la file d'attente (call_queue)
- **Problème :** Les appels PBX entrants ne créent **aucune entrée** dans `call_queue` ni dans `incidents`. Le flux SOS normal (incident → call_queue → claim atomique) est complètement bypassé pour les appels PBX.
- **Impact :** Les appels PBX ne bénéficient pas de la distribution intelligente, du scoring de priorité, ni du claim atomique anti-doublon.

### 4.3 Pas de claim atomique pour les appels PBX
- **Problème :** Quand un appel PBX arrive et que plusieurs postes sont configurés sur la même extension (ring group), il n'y a aucun mécanisme de claim. Deux opérateurs pourraient théoriquement décrocher le même appel.
- **Impact :** Conflit potentiel, pas de gestion "un opérateur prend, les autres voient disparaître".

### 4.4 Quand un opérateur prend un appel SOS/Agora, les autres ne le voient pas disparaître immédiatement
- **Fichier :** `src/components/dashboard/GlobalIncomingCallsTerminal.tsx` (L139–171)
- **Statut :** Partiellement implémenté via Realtime `call_queue` UPDATE → `terminated-channel`, mais :
  - Le polling de 10s (`refetchInterval: 10_000` dans useCallQueue L110) crée un délai de jusqu'à 10s avant que les autres opérateurs voient l'appel disparaître si le Realtime a un lag.
  - La détection repose sur `assigned_operator_id !== currentOpId`, mais si l'opérateur A claim et que le Realtime n'a pas encore propagé, l'opérateur B voit toujours l'appel.
- **Impact :** Doublons visuels, confusion opérateur.

---

## 5. Historique des Appels

### 5.1 Appels PBX absents de l'historique
- **Fichier :** `src/contexts/SipContext.tsx`
- **Problème :** Le flux SIP (incoming INVITE → answer → established → terminated) ne crée **jamais** d'entrée dans la table `call_history`. L'historique affiche exclusivement les appels Agora.
- **Impact :** Aucune traçabilité des appels PBX. Impossible de relire un appel PBX, de consulter sa durée, ou d'auditer les interactions.

### 5.2 Pas de corrélation PBX ↔ Incident
- **Problème :** Même si on créait un record `call_history`, il manque le lien avec un `incident`. Les appels PBX arrivent sans contexte (pas de citizen_id, pas de coordonnées GPS, pas de questionnaire SOS).
- **Impact :** Les appels PBX sont des appels "aveugles" — l'opérateur ne sait pas qui appelle au-delà du numéro affiché par le PBX.

### 5.3 Recherche de numéro PBX dans la base non implémentée
- **Problème :** Quand un numéro appelle via le PBX, le système ne vérifie pas si ce numéro existe dans `users_directory` ou dans les données citoyens. L'affichage montre uniquement le `callerDisplay` du SIP (souvent juste le numéro).
- **Impact :** Perte d'opportunité d'enrichissement contextuel.

---

## 6. Enregistrement des Appels PBX

### 6.1 Aucun enregistrement automatique
- **Problème :** Les appels PBX ne sont pas enregistrés du tout. Le `useCloudRecording` hook utilise Agora Cloud Recording, qui ne fonctionne que pour les canaux Agora. Le flux SIP audio passe par WebRTC direct (PBX → navigateur) sans passer par un serveur d'enregistrement.
- **Impact :** Aucun appel PBX ne peut être réécouté.

### 6.2 Architecture d'enregistrement incompatible
- **Problème :** L'enregistrement Agora Cloud Recording repose sur l'API Agora (acquire → start → stop). Pour le SIP, il faudrait soit :
  - Enregistrer côté PBX (Grandstream UCM supporte l'enregistrement natif)
  - Capturer le flux WebRTC côté navigateur via `MediaRecorder`
  - Router l'audio SIP vers un canal Agora pour bénéficier du même pipeline
- **Impact :** Nécessite une décision architecturale avant implémentation.

---

## 7. Conflits entre Appels Agora et PBX

### 7.1 Pas de gestion de concurrence Agora/SIP
- **Problème :** Si un opérateur est en appel Agora (SOS) et qu'un appel PBX arrive simultanément, les deux systèmes sont complètement isolés. L'overlay SIP (`SipIncomingCallOverlay`) s'affiche PAR-DESSUS le panel d'appel Agora sans aucune coordination.
- **Impact :** Confusion UI, risque de répondre à un appel PBX en plein appel SOS.

### 7.2 Pas de statut "en appel" unifié
- **Problème :** Le statut `is_on_call` dans `users_directory` est mis à jour uniquement pour les appels Agora (via `handleEndLine` dans Index.tsx). Les appels PBX ne modifient pas ce statut.
- **Impact :** Le système pense que l'opérateur est disponible alors qu'il est en appel PBX.

### 7.3 Compteur d'appels actifs non unifié
- **Problème :** `useMultiCall` gère un maximum de 3 lignes Agora. Les appels PBX ne sont pas comptabilisés dans ce plafond. Un opérateur pourrait théoriquement avoir 3 appels Agora + 1 appel PBX actif.
- **Impact :** Surcharge opérateur non détectée.

---

## 8. Problèmes UI/UX

### 8.1 SipIncomingCallOverlay masque tout
- **Fichier :** `src/components/dashboard/SipIncomingCallOverlay.tsx` (L47)
- **Problème :** L'overlay utilise `fixed inset-0 z-[65]` avec un fond noir semi-transparent. Il bloque l'accès au dashboard et aux autres appels en cours.
- **Impact :** L'opérateur ne peut pas interagir avec un appel Agora actif pendant qu'un appel PBX sonne.

### 8.2 Pas de notification sonore distincte PBX vs SOS
- **Fichier :** `src/components/dashboard/SipIncomingCallOverlay.tsx` (L22)
- **Problème :** Le SIP incoming utilise `startRinging("high", "call_center")` — la même sonnerie que les appels internes. Les appels SOS utilisent une sonnerie basée sur la priorité. L'opérateur ne peut pas distinguer auditivement un appel PBX d'un appel interne.

### 8.3 Pas de feedback visuel de la qualité de connexion SIP
- **Problème :** Aucun indicateur de latence WebSocket, de jitter audio, ou de paquets perdus n'est affiché. L'opérateur ne sait pas si la qualité de connexion se dégrade.

### 8.4 SipActiveCallBar non connectée aux actions clés
- **Fichier :** `src/components/dashboard/SipActiveCallBar.tsx`
- **Problème :** La barre d'appel SIP actif n'a pas de bouton "Enregistrer" (car l'enregistrement PBX n'existe pas), ni de bouton "Transférer", ni d'intégration avec le système de dispatch.

---

## 9. Sécurité

### 9.1 Mot de passe SIP en clair dans localStorage
- **Fichier :** `src/contexts/SipContext.tsx` (L140–144)
- **Problème :** La config SIP incluant le mot de passe est stockée en JSON brut dans `localStorage`. N'importe quel script ou extension de navigateur peut lire ce mot de passe.
- **Impact :** Risque de compromission des identifiants SIP.

### 9.2 Pas de validation des entrées dans SipConfigPanel
- **Fichier :** `src/components/dashboard/SipConfigPanel.tsx`
- **Problème :** Aucune validation n'est faite sur l'URL WSS (doit commencer par `wss://`), le domaine SIP (format IP ou FQDN), l'extension (numérique), etc. Une config invalide est simplement passée au UserAgent qui échoue silencieusement.

---

## 10. Architecture Générale

### 10.1 Deux systèmes d'appels complètement découplés
- **Problème fondamental :** Agora RTC et SIP/WebRTC sont deux pipelines audio entièrement séparés, avec des UIs séparées, des bases de données séparées (call_history pour Agora, rien pour SIP), des sonneries séparées, et des logiques de distribution séparées.
- **Impact :** L'expérience "centre d'appels 911" est fragmentée. Un appel PBX est un citoyen de seconde classe par rapport à un appel Agora.

### 10.2 SipProvider au mauvais niveau de l'arbre
- **Fichier :** `src/App.tsx` (L123)
- **Problème :** `SipProvider` englobe tout, y compris les routes publiques et les utilisateurs non-opérateurs. Il devrait être monté uniquement pour les opérateurs ayant accès au centre d'appels.

### 10.3 Pas de métriques de performance SIP
- **Problème :** Aucune télémétrie n'est collectée (nombre d'appels PBX, taux de réponse, durée moyenne, taux de déconnexion SIP). Impossible de monitorer la santé du système PBX.
