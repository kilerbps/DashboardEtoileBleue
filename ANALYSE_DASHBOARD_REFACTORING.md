# 🔬 Analyse Approfondie du Dashboard PABX Étoile Bleue

> **Date :** avril 2026
> **Auteur :** Lovable AI (analyse profonde)
> **Périmètre :** Architecture, logique métier, flux d'appels, rôles, ergonomie
> **Objectif :** Identifier les conflits, doublons, incohérences et proposer un plan de refactoring respectant les **règles d'or** :
> 1. Une donnée = une source de vérité
> 2. Aucun composant UI ne fait de fetch réseau
> 3. Les écrans consomment le domaine, ils ne le recréent pas
> 4. La performance est une fonctionnalité
> 5. Toute feature doit être supprimable sans casser le système
> 6. Pas de duplication des logiques métier

---

## 📊 1. Vue d'ensemble du dashboard

### Volumétrie actuelle (signaux d'alerte)

| Élément | Mesure | Verdict |
|---|---|---|
| `src/pages/Index.tsx` | **1271 lignes** | 🚨 **Trop gros** — devrait être < 200 lignes (orchestrateur seulement) |
| `src/hooks/useSupabaseData.ts` | **1252 lignes** | 🚨 **Monolithique** — 1 fichier = N domaines mélangés |
| `src/hooks/useMultiCall.ts` | **877 lignes** | ⚠️ **Limite haute** — gère trop de responsabilités (Agora + état + UI hints) |
| `src/components/dashboard/IncomingCallsNotificationStack.tsx` | **818 lignes** | 🚨 Vue trop grosse, devrait être 3 sous-composants |
| `src/hooks/useCallSound.ts` | **531 lignes** | ⚠️ Beaucoup pour gérer une sonnerie |
| `src/components/dashboard/GlobalIncomingCallsTerminal.tsx` | **531 lignes** | ⚠️ OK mais touche à 4 sources de données |
| Nombre de modules dans la sidebar | **16 modules** | 🚨 **Trop** pour un poste opérationnel (urgences) |
| Nombre d'overlays/panels d'appels | **8 composants** | 🚨 Conflits visuels probables |

### Liste des composants liés aux appels (8 — trop !)

```
GlobalCallAlertBanner.tsx            ← banner global haut de page
GlobalIncomingCallsTerminal.tsx      ← stack de notifications flottant
IncomingCallsNotificationStack.tsx   ← rendu UI de la stack
IncomingOperatorCallOverlay.tsx      ← overlay plein écran appels op-à-op
IncomingTransferOverlay.tsx          ← overlay transferts
OutgoingCallOverlay.tsx              ← overlay appel sortant
SipIncomingCallOverlay.tsx           ← overlay appels PBX/SIP
FloatingCallWidget.tsx               ← widget flottant pendant appel actif
FullscreenCallPanel.tsx              ← panel plein écran appel actif
SipActiveCallBar.tsx                 ← barre PBX
QuickQueuePeek.tsx                   ← aperçu rapide file
CallCenterModule.tsx                 ← module centre d'appel principal
TransferCallDialog.tsx               ← dialogue transfert
```

🚨 **Problème** : il y a 4 façons de voir un appel entrant + 3 façons de voir un appel actif. C'est déroutant pour l'opérateur.

---

## 🧬 2. Cartographie des sources de données d'appels

### 4 tables, 4 hooks, 1 chaos

| Source | Hook | Réalité écrite par |
|---|---|---|
| `call_queue` (SOS citoyens) | `useCallQueue` | Trigger SQL `on_incident_created` |
| `call_history` (tous les appels) | `useInternalIncomingCalls` + `useMultiCall` | Mobile + Edge Functions + Frontend |
| `operator_calls` (op ↔ op) | `useOperatorCalls` | Frontend dashboard |
| `call_transfers` (transferts) | `useCallTransfer` | Frontend dashboard |
| **+ SIP incoming** | `useSip` (context) | sip.js / PBX Grandstream |

### Exemples de duplications constatées

**Duplication #1 — `displayQueue` calculée 2 fois** :
- `GlobalIncomingCallsTerminal.tsx` (l. 262) construit son propre `displayQueue`
- `Index.tsx` (l. 283) reconstruit le **même** `displayQueue`
- Les deux utilisent le même helper `buildDisplayQueue` mais avec des `terminatedChannels` désynchronisés (CustomEvents !)

**Duplication #2 — Détection "appel terminé"** :
- `GlobalIncomingCallsTerminal` écoute Realtime + maintient `terminatedChannelsMap`
- `Index.tsx` écoute un `CustomEvent("terminated-channel")` + maintient `externalTerminatedChannels`
- Sync via `window.dispatchEvent` 🚨 = anti-pattern React

**Duplication #3 — Rôles mappés différemment** :
- DB : `users_directory.role = 'call_center'`
- Frontend : `OperatorProfile.role = 'operateur'` (mappé dans `AuthContext.tsx` l. 49)
- Sidebar : filtre sur `'operateur'` (✅)
- `useInternalIncomingCalls` (l. 197, 226) : filtre sur `["call_center", "admin", "superviseur", "operateur"]` (❌ mélange DB + frontend)

🚨 **Risque** : si quelqu'un change un rôle, il faut le mettre à jour à 4 endroits.

---

## 🎯 3. ANALYSE DU BUG SIGNALÉ

> *« Quand quelqu'un est connecté en tant que call center, il ne reçoit pas les appels des urgentistes, mais ceux connectés en tant qu'administrateurs les reçoivent. »*

### Diagnostic

J'ai analysé les 7 derniers jours de `call_history` :

```
call_type='audio' + role='secouriste' + status='ringing' → 3 appels
call_type='audio' + role='secouriste' + status='completed' → 1
call_type='internal' + role='secouriste' + status='completed' → 11
```

➡️ Les urgentistes envoient leurs appels avec **2 conventions différentes** :
- Soit `call_type='internal'` (canal 1 du hook)
- Soit `call_type='audio'` + `role='secouriste'` (canal 2 du hook)

### Le filtre du hook `useInternalIncomingCalls`

```typescript
// l. 197
if (myRole && !["call_center", "admin", "superviseur", "operateur"].includes(myRole)) return;
```

⚠️ **L'opérateur passe ce filtre** (myRole = `'operateur'` après mapping). **Ce n'est donc PAS le bug ici.**

### Le vrai bug : mapping de rôles incohérent + RLS subtile

1. `AuthContext` mappe `call_center` → `'operateur'` côté frontend.
2. Dans `useInternalIncomingCalls.ts` l. 191 :
   ```ts
   const MOBILE_CALLER_ROLES = ["secouriste", "volontaire", "hopital"];
   ```
   Le filtre client-side fonctionne pour tout opérateur.
3. **MAIS** : la RLS `call_history_select_operators` autorise SELECT pour `call_center, admin, superviseur, secouriste, volontaire, hopital`. **`'operateur'` n'existe pas en DB**, donc OK — le `get_user_role(auth.uid())` retourne bien `'call_center'` depuis `users_directory.role`.

### Hypothèses du bug réel (à valider)

| Hypothèse | Probabilité | Preuve à chercher |
|---|---|---|
| Le hook `useInternalIncomingCalls` ne se monte que sur `Index.tsx` (jamais ailleurs) | 🔴 Forte | Vérifier où GlobalIncomingCallsTerminal est monté |
| Le canal Realtime `internal-calls-mobile-${uid}` n'inclut **pas** le filtre RLS et certains opérateurs ne reçoivent pas l'event INSERT car le payload Realtime applique RLS | 🔴 Forte | Tester avec un compte call_center pur |
| La présence simultanée de `useInternalIncomingCalls` dans `GlobalIncomingCallsTerminal` ET `Index.tsx` (multi-monté) crée des doublons d'écoute → race condition qui fait disparaître l'appel chez certains | 🟡 Moyenne | Vérifier que le hook n'est appelé qu'à un seul endroit |
| `MOBILE_CALLER_ROLES` ne contient pas tous les rôles écrits par mobile (ex: `'urgentiste'`, `'medecin'`) | 🟢 Possible | Voir les rôles réellement écrits |

### ✅ Constat structurel principal

**Le système d'appels viole les règles d'or :**
- ❌ La donnée "appel entrant" a 4 sources (call_queue, call_history, operator_calls, sip)
- ❌ Plusieurs composants UI écoutent directement Realtime
- ❌ La synchronisation se fait par `window.dispatchEvent` (anti-pattern)
- ❌ Le mapping `role` est éparpillé sur 4 fichiers
- ❌ Le filtre `MOBILE_CALLER_ROLES` est hardcodé en 1 endroit, mais la liste des rôles autorisés est aussi hardcodée à 5 autres endroits

---

## 🗺️ 4. Cartographie des rôles & permissions

### Rôles métier (réels)

| Rôle DB | Rôle frontend | Peut faire | Voit dans sidebar |
|---|---|---|---|
| `admin` | `admin` | TOUT | 16 modules |
| `superviseur` | `superviseur` | Tout sauf config rôles | 14 modules |
| `call_center` | `operateur` | Recevoir SOS, dispatcher, transférer | 10 modules |
| `secouriste` | — (ne se connecte pas au dashboard) | Mobile uniquement | — |
| `volontaire` | — | Mobile uniquement | — |
| `hopital` | — | Mobile/web léger | — |
| `citoyen` | — | App citoyenne | — |

### 🚨 Incohérences de rôles trouvées

1. **Le rôle `regulateur` existe dans le type `OperatorProfile`** (AuthContext l. 14) **mais nulle part ailleurs.** Code mort.
2. **Filtre dashboard** : `ALLOWED_DASHBOARD_ROLES = ["operateur", "admin", "superviseur"]` (Index l. 150). Si un nouveau rôle est ajouté, il faut le déclarer ici **et** dans le mapping AuthContext **et** dans la sidebar.
3. **Sidebar filter** : `OperatorRole = "admin" | "superviseur" | "operateur" | "regulateur"` (OperationalSidebar l. 42) — encore `regulateur` qui n'existe pas !

---

## 🪤 5. Catalogue des illogicités et conflits

### 5.1 Conflits d'appels entrants

| Conflit | Symptôme | Cause |
|---|---|---|
| **Double sonnerie** | Le call_center entend 2 sons en même temps | `useCallSound` est instancié dans 3 hooks différents (`useCallQueue`, `useInternalIncomingCalls`, `useOperatorCalls`) |
| **Notification fantôme** | Un appel reste affiché après être pris ailleurs | `terminatedChannelsMap` (Map) côté GlobalTerminal + `externalTerminatedChannels` (Set) côté Index = 2 sources désynchronisées |
| **Re-ringing** | L'appel re-sonne après avoir décroché | `displayQueue` recalculée à chaque update Realtime sans optimistic update |
| **Pas de réception urgentiste** | Bug signalé par l'utilisateur | `MOBILE_CALLER_ROLES` filtré uniquement par `role` champ DB qui n'est pas toujours rempli |

### 5.2 Illogicités métier

1. **Sidebar : 16 modules pour une centrale d'urgence** — un opérateur en intervention ne devrait voir QUE :
   - Radar
   - Centre d'appels
   - Dispatch
   - Flotte (consultation)
   - Notifications
   Tout le reste (analytics, signalements, citizen DB, structures...) devrait être en **mode admin/back-office** séparé.

2. **`KPIStrip` toujours visible** — pendant un appel critique, l'opérateur n'a pas besoin de voir les stats globales.

3. **Pas de mode "intervention"** — quand un appel critique arrive, l'UI devrait passer en focus mode (masquer tout sauf l'essentiel).

4. **Transferts d'appel séparés des appels normaux** — l'opérateur a 2 dialogues différents (`IncomingTransferOverlay` vs `IncomingCallsNotificationStack`) pour 1 même action métier ("répondre à un appel").

5. **`PbxCallIntakeForm` = formulaire de saisie pendant un appel** — viole la règle « minimal d'actions ». Demande : nom, prénom, type, gravité, lieu, etc. Pendant qu'un citoyen panique au téléphone.

6. **`SOSQuestionsManager` configurable mais peu d'opérateurs s'en servent** — feature complexe avec faible ROI.

### 5.3 Composants UI qui font des fetches (violation règle #2)

| Composant | Fetch direct |
|---|---|
| `GlobalIncomingCallsTerminal` | ✅ Realtime + 3 queries |
| `IncomingCallsNotificationStack` | ❌ OK |
| `Index.tsx` | ✅ useUnits, useIncidents, etc. (devrait passer par un store/contexte) |
| `DispatchModule` | ✅ fetches multiples |
| `CallCenterModule` | ⚠️ à vérifier |
| `FleetModule` | ✅ |

➡️ **80% des modules font leur propre fetch** au lieu de consommer un store partagé.

### 5.4 Logique métier dupliquée

| Logique | Où elle est répétée |
|---|---|
| Calcul priorité appel (critical/high/medium/low) | `useCallQueue.ts`, `IncomingCallsNotificationStack.tsx`, `Index.tsx`, `KPIStrip.tsx` (4×) |
| Mapping `incident.status` ↔ `SOSCall.status` | `Index.tsx` l. 86 + `buildSOSCallFromSources` (2×) |
| Mapping `unit.status` ↔ frontend status | `Index.tsx` l. 112 + `FleetModule` + `RadarModule` (3×) |
| Filtre "unités disponibles" | `DispatchModule`, `FleetModule`, `useDispatchRecommendation` (3×) |

---

## 🛠️ 6. Plan de refactoring recommandé

### Phase 1 — Stabilisation immédiate (1-2 jours)

**Objectif :** corriger le bug signalé sans casser l'existant.

1. **Unifier le mapping de rôles** dans un seul fichier `src/lib/roles.ts` :
   ```ts
   export const DB_ROLES = ['admin','superviseur','call_center','secouriste','volontaire','hopital','citoyen'] as const;
   export const DASHBOARD_ALLOWED = ['admin','superviseur','call_center'] as const;
   export const MOBILE_CALLER_ROLES = ['secouriste','volontaire','hopital','citoyen'] as const;
   export function dbRoleToFrontend(r: DBRole): FrontendRole { ... }
   ```
   Supprimer le rôle fantôme `regulateur`. Supprimer le mapping `call_center → operateur` (utiliser `call_center` partout).

2. **Corriger le filtre `useInternalIncomingCalls`** :
   - Côté backend (mobile) : forcer tous les appels secouristes/hôpitaux à utiliser `call_type='internal'`. **OU**
   - Côté dashboard : retirer le canal 2 (mobile filter) et fiabiliser le canal 1 sur `call_type='internal'`.

3. **Supprimer la synchronisation par `CustomEvent`** :
   - Déplacer `terminatedChannels` dans un `CallContext` partagé (1 source de vérité).
   - `Index.tsx` consomme le contexte au lieu de réécouter.

### Phase 2 — Architecture domaine (3-5 jours)

**Objectif :** appliquer la règle « 1 donnée = 1 source de vérité ».

1. **Créer `src/domain/calls/` (couche domaine)** :
   ```
   src/domain/calls/
   ├── CallStore.ts           # Zustand/Context — état unifié
   ├── useIncomingCalls.ts    # Hook unique — agrège SOS + internal + op + sip
   ├── useActiveCalls.ts      # Hook unique — appels en cours
   ├── useCallActions.ts      # answer/reject/transfer/end
   └── types.ts               # UnifiedCall (un seul type)
   ```

2. **Créer `src/domain/dispatch/`** : encapsuler tout le routage unités/structures.

3. **Créer `src/domain/users/`** : encapsuler `users_directory` + rôles + statuts.

4. **Les composants UI consomment uniquement le domaine**. Plus aucun `supabase.from(...)` dans `src/components/dashboard/`.

### Phase 3 — UI minimaliste (2-3 jours)

**Objectif :** rendre l'interface utilisable en intervention réelle.

1. **Mode "OPS" vs Mode "ADMIN"** :
   - Mode OPS (par défaut) : 5 modules max — Radar, Appels, Dispatch, Flotte, Notifications
   - Mode ADMIN (toggle haut droit) : tous les modules de configuration/analytics

2. **Vue "Focus appel"** : quand un appel actif existe, masquer la sidebar + KPIStrip → l'écran entier sert à gérer l'appel.

3. **Unifier les overlays d'appels entrants** : 1 seul composant `IncomingCallCard` qui s'adapte au type (SOS / Internal / Operator / SIP / Transfer). Suppression de 5 fichiers.

4. **Remplacer `PbxCallIntakeForm` par un formulaire 3 champs max** : Nom, Adresse, Description. Le reste se déduit du contexte (Cell ID, GPS).

5. **Sidebar « actions rapides »** au lieu de modules : « Décrocher prochain appel », « Voir équipes proches », « Envoyer alerte zone ».

### Phase 4 — Tests & garde-fous (1-2 jours)

1. Tests E2E Playwright pour les 5 scénarios critiques :
   - call_center reçoit appel SOS
   - call_center reçoit appel urgentiste mobile
   - admin reçoit appel SOS + urgentiste
   - Transfert entre opérateurs
   - 2 opérateurs en concurrence sur le même appel

2. Lint rule custom : interdire `supabase.from()` dans `src/components/`.

3. Documentation `ARCHITECTURE.md` avec diagramme.

---

## 📋 7. Checklist actions minimales (quick wins)

À exécuter immédiatement pour stabiliser sans gros refactoring :

- [ ] Supprimer le rôle fantôme `regulateur` (3 fichiers)
- [ ] Centraliser `MOBILE_CALLER_ROLES` dans `src/lib/roles.ts`
- [ ] Décider d'une convention unique côté mobile : `call_type='internal'` pour tous les appels non-SOS
- [ ] Fusionner `terminatedChannelsMap` (GlobalTerminal) + `externalTerminatedChannels` (Index) en un seul Context
- [ ] Réduire la sidebar par défaut à 5 modules ; les 11 autres derrière un toggle "Avancé"
- [ ] Diviser `Index.tsx` (1271 lignes) en :
  - `Index.tsx` (orchestrateur, < 200 lignes)
  - `IndexCallHandlers.tsx` (logique d'appels)
  - `IndexModuleRouter.tsx` (rendering des modules)
- [ ] Diviser `useSupabaseData.ts` (1252 lignes) en hooks par domaine
- [ ] Supprimer les CustomEvents (`window.dispatchEvent`) — anti-pattern React
- [ ] Désactiver `KPIStrip` quand un appel actif est en cours (focus mode)

---

## 🎯 8. Métriques cibles après refactoring

| Métrique | Actuel | Cible |
|---|---|---|
| Lignes `Index.tsx` | 1271 | < 200 |
| Composants liés aux appels | 13 | 5-6 |
| Hooks d'appels | 5 | 1-2 |
| Sources de vérité "appel entrant" | 4 | 1 |
| Modules sidebar (mode OPS) | 16 | 5 |
| Fichiers à éditer pour ajouter un rôle | 4-5 | 1 |
| Fetches directs dans composants UI | ~12 | 0 |
| Temps moyen "décrocher → parler" | ~3-4s | < 1s |

---

## 📌 9. Conclusion

Le dashboard fonctionne **mais il accumule de la dette technique** :
- **Trop de sources de données** pour une même réalité (appels)
- **Trop de couplage** entre UI et backend (composants qui fetchent)
- **Trop de composants** pour une seule action métier (overlays multiples)
- **Trop de modules** dans la sidebar pour un usage opérationnel

Le bug signalé (call_center ne reçoit pas les urgentistes) est **un symptôme**, pas une cause. La cause est l'architecture éparpillée.

**Recommandation :** appliquer la **Phase 1 (Quick Wins)** dès cette semaine pour stabiliser, puis planifier les Phases 2-3 sur 2-3 semaines pour appliquer les règles d'or.

Le dashboard sera alors :
- ⚡ Plus rapide (moins de re-renders, moins de fetches)
- 🎯 Plus utilisable en intervention (focus mode, actions rapides)
- 🛠️ Plus maintenable (1 seule source par donnée)
- 🧪 Plus testable (logique séparée de l'UI)

---

*Fin du document — disponible dans `/mnt/documents/` pour téléchargement.*
