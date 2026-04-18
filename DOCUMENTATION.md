# PABX Étoile Bleue — Documentation Technique Complète

> **Document destiné aux développeurs, agents IA et équipes de maintenance.**
> Décrit exhaustivement l'architecture, les composants, les flux de données,
> l'intégration Supabase, les flux d'appels Agora et l'interopérabilité mobile.

---

## Table des matières

1. [Vue d'ensemble](#1-vue-densemble)
2. [Architecture technique](#2-architecture-technique)
3. [Stack technologique](#3-stack-technologique)
4. [Design System](#4-design-system)
5. [Base de données — Schéma Supabase](#5-base-de-données--schéma-supabase)
6. [Authentification](#6-authentification)
7. [Temps réel (Realtime)](#7-temps-réel-realtime)
8. [Système d'appels — Architecture complète](#8-système-dappels--architecture-complète)
9. [Intégration Agora RTC](#9-intégration-agora-rtc)
10. [Composants — Inventaire complet](#10-composants--inventaire-complet)
11. [Hooks — Couche métier](#11-hooks--couche-métier)
12. [Edge Functions](#12-edge-functions)
13. [Flux de données par module](#13-flux-de-données-par-module)
14. [Interopérabilité Mobile (Flutter)](#14-interopérabilité-mobile-flutter)
15. [Sécurité (RLS)](#15-sécurité-rls)
16. [Variables d'environnement & Secrets](#16-variables-denvironnement--secrets)
17. [Conventions de code](#17-conventions-de-code)
18. [Checklist d'intégration](#18-checklist-dintégration)

---

## 1. Vue d'ensemble

**PABX Étoile Bleue** est un système de commandement des urgences sanitaires pour le **Ministère de la Santé Publique, Hygiène et Prévoyance Sociale** de la **République Démocratique du Congo (RDC)**.

C'est un centre d'appels d'urgence (PABX) web, conçu pour :
- Recevoir et traiter les appels SOS des citoyens (audio + vidéo)
- Dispatcher les unités d'intervention (police, pompiers, ambulances)
- Permettre la communication entre opérateurs du centre
- Gérer les signalements et plaintes citoyens
- Monitorer en temps réel la flotte et les structures sanitaires

### Modules fonctionnels

| Module | Fichier | Table(s) DB | Description |
|--------|---------|-------------|-------------|
| **Radar Tactique** | `RadarModule.tsx` | `units`, `incidents`, `health_structures` | Carte Mapbox temps réel des unités, SOS et structures |
| **Centre d'Appels** | `CallCenterModule.tsx` | `call_queue`, `call_history`, `incidents` | File d'attente SOS, triage, décrochage |
| **Dispatch** | `DispatchModule.tsx` | `dispatches`, `incidents`, `units` | Assignation d'unités, timeline d'intervention |
| **Gestion Flotte** | `FleetModule.tsx` | `units` | CRUD unités mobiles, télémétrie GPS |
| **Gestion Agents** | `AgentsModule.tsx` | `agents`, `units` | CRUD agents, rattachement aux unités |
| **Structures Sanitaires** | `StructuresModule.tsx` | `health_structures` | CRUD structures, filtrage par spécialité |
| **Base Citoyens** | `CitizenDBModule.tsx` | `citizen_directory` | Profils citoyens, historique d'appels |
| **Signalements** | `SignalementsModule.tsx` | `signalements`, `signalement_media`, `signalement_notes` | Plaintes citoyens, médias, export CSV |
| **Analytiques** | `AnalyticsModule.tsx` | `incidents`, `call_history`, `units` | KPIs, graphiques recharts |
| **Équipe** | `OperatorPanel.tsx` | `profiles`, `operator_calls` | Liste opérateurs, appels inter-opérateurs |
| **Notifications** | `NotificationCenter.tsx` | — (état local) | Alertes temps réel |
| **Appels Vidéo** | `VideoCallPanel.tsx` | `operator_calls` | Interface vidéo PiP via Agora |
| **Transcription** | `TranscriptionPanel.tsx` | `call_transcriptions` | Transcription temps réel (ElevenLabs Scribe) |

---

## 2. Architecture technique

```
src/
├── components/
│   ├── dashboard/                    # ~30 composants opérationnels
│   │   ├── ActiveCallBar.tsx            # Barre d'appel en cours
│   │   ├── AgentsModule.tsx             # CRUD agents
│   │   ├── AnalyticsModule.tsx          # Dashboard analytique
│   │   ├── CallCenterModule.tsx         # File d'attente SOS
│   │   ├── CallDetailPanel.tsx          # Fiche d'intervention
│   │   ├── CallQueuePanel.tsx           # Panneau file d'attente
│   │   ├── CitizenDBModule.tsx          # Base citoyens
│   │   ├── DispatchModule.tsx           # Assignation unités
│   │   ├── FleetModule.tsx              # Gestion flotte
│   │   ├── FloatingCallWidget.tsx       # Widget appel flottant (multi-lignes)
│   │   ├── FullscreenCallPanel.tsx      # Panel appel plein écran
│   │   ├── IncomingCallOverlay.tsx      # Overlay appel SOS entrant
│   │   ├── IncomingOperatorCallOverlay.tsx # Overlay appel opérateur entrant
│   │   ├── IncomingTransferOverlay.tsx  # Overlay transfert entrant
│   │   ├── KPIStrip.tsx                 # Bande KPI horizontale
│   │   ├── MapboxRadar.tsx              # Carte Mapbox GL JS
│   │   ├── MessagingPanel.tsx           # Messagerie texte/audio
│   │   ├── MiniMapbox.tsx               # Mini-carte dans les panels
│   │   ├── MultiCallBar.tsx             # Barre multi-appels
│   │   ├── NotificationCenter.tsx       # Centre notifications
│   │   ├── OperationalSidebar.tsx       # Navigation latérale
│   │   ├── OperatorPanel.tsx            # Gestion équipe opérateurs
│   │   ├── OutgoingCallOverlay.tsx      # Overlay appel sortant
│   │   ├── RadarModule.tsx              # Module radar complet
│   │   ├── SignalementsModule.tsx        # Signalements citoyens
│   │   ├── StructuresModule.tsx         # Structures sanitaires
│   │   ├── TranscriptionPanel.tsx       # Transcription temps réel
│   │   ├── TransferCallDialog.tsx       # Dialogue de transfert
│   │   ├── UnitDetailPanel.tsx          # Fiche unité
│   │   ├── UserProfilePanel.tsx         # Profil opérateur
│   │   └── VideoCallPanel.tsx           # Interface vidéo Agora
│   └── ui/                           # Composants shadcn/ui (ne pas modifier)
├── contexts/
│   ├── AuthContext.tsx                # Authentification Supabase Auth
│   ├── AgoraContext.tsx               # Contexte Agora (appels simples)
│   └── ThemeContext.tsx               # Thème clair/sombre
├── data/
│   └── mockData.ts                   # Types TypeScript + données de démo
├── hooks/
│   ├── useAgora.ts                   # Hook Agora RTC (appels simples)
│   ├── useMultiCall.ts               # Hook multi-lignes Agora (jusqu'à 3)
│   ├── useOperatorCalls.ts           # Signalisation appels inter-opérateurs
│   ├── useCallTransfer.ts            # Transferts d'appels
│   ├── useCallQueue.ts               # File d'attente intelligente
│   ├── useCallSound.ts               # Sonnerie Web Audio API
│   ├── useCallerGeolocation.ts        # Géolocalisation appelant
│   ├── useSupabaseData.ts            # Couche d'accès données (React Query)
│   └── use-mobile.tsx                # Détection viewport mobile
├── integrations/supabase/
│   ├── client.ts                     # Client Supabase (auto-généré)
│   └── types.ts                      # Types DB (auto-généré)
├── lib/
│   ├── radarMarkers.ts               # Normalisation marqueurs carte
│   └── utils.ts                      # Utilitaires (cn, etc.)
├── pages/
│   ├── Index.tsx                     # Orchestrateur principal
│   ├── Login.tsx                     # Connexion opérateur
│   └── NotFound.tsx                  # Page 404
├── App.tsx                           # Routage + Providers
├── main.tsx                          # Point d'entrée React
└── index.css                         # Design tokens (HSL)
```

### Principe d'orchestration

`Index.tsx` est le cerveau de l'application. Il centralise :
- L'état global des appels (via `useMultiCall`)
- La signalisation inter-opérateurs (via `useOperatorCalls`)
- Les transferts d'appels (via `useCallTransfer`)
- La file d'attente (via `useCallQueue`)
- Les données temps réel (via `useSupabaseData`)

```
Index.tsx (orchestrateur)
  ├── useMultiCall()         → lignes d'appels actives (max 3)
  ├── useOperatorCalls()     → signalisation appels opérateurs
  ├── useCallTransfer()      → transferts d'appels
  ├── useCallQueue()         → file d'attente SOS
  ├── useUnits()             → unités en temps réel
  ├── useIncidents()         → incidents en temps réel
  ├── useStructures()        → structures sanitaires
  └── useSignalements()      → signalements citoyens
```

---

## 3. Stack technologique

| Couche | Technologies |
|--------|-------------|
| Framework | React 18.3 + TypeScript 5.8 |
| Build | Vite 5.4 (plugin SWC) |
| Styling | Tailwind CSS 3.4 + Design tokens (HSL) |
| Composants UI | shadcn/ui (Radix primitives) |
| Graphiques | recharts 2.15 |
| Animations | framer-motion 12 |
| Routing | react-router-dom 6.30 |
| State serveur | TanStack React Query 5.83 |
| Panneaux | react-resizable-panels 2.1 |
| Typographie | IBM Plex Sans + IBM Plex Mono (@fontsource) |
| Backend | **Supabase** (PostgreSQL, Auth, Realtime, Storage, Edge Functions) |
| Appels temps réel | **Agora RTC SDK** (agora-rtc-sdk-ng 4.24) |
| Cartographie | **Mapbox GL JS** (mapbox-gl 3.20) |
| Transcription | **ElevenLabs Scribe** (via Edge Function) |

---

## 4. Design System

### Tokens CSS (src/index.css)

Tous les composants utilisent des classes Tailwind sémantiques. **Ne jamais utiliser de couleurs brutes.**

| Token | HSL | Usage |
|-------|-----|-------|
| `--background` | `0 0% 6%` | Fond principal |
| `--foreground` | `0 0% 95%` | Texte principal |
| `--card` | `0 0% 9%` | Panneaux, cartes |
| `--primary` | `214 84% 56%` | Actions, boutons (#4589FF) |
| `--muted` | `0 0% 11%` | Éléments atténués |
| `--muted-foreground` | `0 0% 48%` | Texte secondaire |
| `--accent` | `0 0% 14%` | Hover, focus |
| `--success` | `142 71% 45%` | Disponible, résolu |
| `--warning` | `38 92% 50%` | En intervention |
| `--critical` | `0 72% 51%` | Urgence, erreur |
| `--border` | `0 0% 16%` | Bordures |
| `--police` | `214 84% 56%` | Police Nationale Congolaise |
| `--pompier` | `0 72% 51%` | Protection Civile |
| `--medical` | `30 95% 55%` | Ambulances / EMU |

### Conventions visuelles

- **Coins** : 0px (sharp) ou 2px max (esthétique industrielle)
- **Taille texte** : 8-13px (dense, opérationnel)
- **Espacement** : multiples de 4px via Tailwind
- **Mode** : Principalement sombre (thème Carbon)

---

## 5. Base de données — Schéma Supabase

### Tables principales

#### `profiles` — Opérateurs du centre
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant profil |
| `user_id` | uuid | FK → auth.users.id (auto via trigger) |
| `full_name` | text | Nom complet |
| `role` | text | `operator`, `admin`, `supervisor`, `dispatcher` |
| `status` | text | `online`, `offline`, `busy`, `break` |
| `is_on_call` | boolean | Opérateur en communication |
| `active_call_id` | text | ID appel en cours |
| `badge_number` | text | Numéro de matricule |
| `phone` | text | Téléphone |
| `avatar_url` | text | URL photo (Storage bucket `avatars`) |
| `specialties` | text[] | Spécialités |
| `last_seen_at` | timestamptz | Dernière activité |

**Trigger automatique** : `handle_new_user()` crée un profil à chaque inscription.

#### `incidents` — Signaux d'urgence
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `reference` | text | Code unique (ex: `INC-2024-0891`) |
| `type` | text | Type d'urgence (`cardiaque`, `traumatisme`, etc.) |
| `title` | text | Titre court |
| `description` | text | Description détaillée |
| `priority` | enum | `critical`, `high`, `medium`, `low` |
| `status` | enum | `new`, `dispatched`, `in_progress`, `resolved`, `archived` |
| `caller_name` | text | Nom de l'appelant |
| `caller_phone` | text | Téléphone appelant |
| `location_lat/lng` | float8 | Coordonnées GPS (WGS84) |
| `location_address` | text | Adresse textuelle |
| `commune`, `ville`, `province` | text | Division administrative RDC |
| `assigned_operator_id` | uuid | FK → profiles.id |
| `caller_realtime_lat/lng` | float8 | Position GPS temps réel de l'appelant |
| `media_urls` | text[] | URLs médias associés |

**Trigger** : `on_incident_created()` insère automatiquement dans `call_queue`.

#### `call_queue` — File d'attente d'appels
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `incident_id` | uuid | FK → incidents.id |
| `call_id` | uuid | FK → call_history.id |
| `channel_name` | text | Canal Agora à rejoindre |
| `caller_name/phone` | text | Identité appelant |
| `priority` | text | `critical`, `high`, `medium`, `low` |
| `category` | text | Catégorie d'urgence |
| `status` | text | `waiting`, `assigned`, `answered`, `completed`, `abandoned` |
| `assigned_operator_id` | uuid | FK → profiles.id (auto-assigné) |
| `estimated_wait_seconds` | int | Temps d'attente estimé |
| `caller_lat/lng` | float8 | Position GPS |

**Cycle de vie** : `waiting` → `assigned` (auto) → `answered` → `completed`

#### `call_history` — Historique des appels
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `channel_name` | text | Canal Agora |
| `call_type` | enum | `incoming`, `outgoing`, `internal` |
| `status` | enum | `ringing`, `active`, `completed`, `missed`, `failed` |
| `operator_id` | uuid | FK → profiles.id |
| `incident_id` | uuid | FK → incidents.id |
| `started_at` | timestamptz | Début de l'appel |
| `answered_at` | timestamptz | Moment du décrochage |
| `ended_at` | timestamptz | Fin de l'appel |
| `duration_seconds` | int | Durée totale |
| `has_video` | boolean | Appel vidéo ? |
| `caller_name/phone` | text | Identité appelant |
| `caller_lat/lng` | float8 | Position GPS |

#### `operator_calls` — Appels inter-opérateurs
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `caller_profile_id` | uuid | FK → profiles.id (appelant) |
| `callee_profile_id` | uuid | FK → profiles.id (appelé) |
| `channel_name` | text | Canal Agora dédié |
| `call_type` | text | `audio` ou `video` |
| `status` | text | `ringing`, `active`, `ended`, `rejected`, `cancelled` |
| `caller_name` | text | Nom de l'appelant |
| `started_at` | timestamptz | Début |
| `answered_at` | timestamptz | Décrochage |
| `ended_at` | timestamptz | Fin |

#### `call_transfers` — Transferts d'appels
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `from_operator_id` | uuid | Expéditeur |
| `to_operator_id` | uuid | Destinataire |
| `call_id` | text | ID de l'appel transféré |
| `call_type` | text | `audio`, `video` |
| `channel_name` | text | Canal Agora |
| `incident_id` | uuid | FK → incidents.id |
| `status` | text | `pending`, `accepted`, `rejected`, `cancelled` |
| `transfer_notes` | text | Notes de contexte |
| `context_data` | jsonb | Métadonnées (nom appelant, priorité, etc.) |

#### `call_transcriptions` — Transcriptions temps réel
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `call_id` | text | ID de l'appel |
| `speaker` | text | `operator`, `caller`, `unknown` |
| `content` | text | Texte transcrit |
| `timestamp_ms` | bigint | Timestamp en millisecondes |
| `is_final` | boolean | Transcription finale vs partielle |
| `language` | text | Langue détectée |
| `incident_id` | uuid | FK → incidents.id |

#### `call_recordings` — Enregistrements d'appels
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `call_id` | uuid | FK → call_history.id |
| `file_url` | text | URL du fichier (Storage) |
| `file_type` | text | `audio`, `video` |
| `duration_seconds` | int | Durée |
| `agora_resource_id` | text | ID ressource Agora Cloud Recording |
| `agora_sid` | text | SID session Cloud Recording |

#### `units` — Unités mobiles (véhicules d'intervention)
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `callsign` | text | Indicatif radio (ex: `ALPHA-01`) |
| `type` | text | `police`, `pompier`, `medical` |
| `status` | enum | `available`, `dispatched`, `en_route`, `on_scene`, `returning`, `offline` |
| `location_lat/lng` | float8 | Position GPS temps réel |
| `heading` | int | Cap 0-360° |
| `agent_name` | text | Nom de l'agent principal |
| `battery` | int | % batterie tablette |
| `network` | text | `4G`, `LTE`, `VSAT`, `3G` |
| `vehicle_type/plate` | text | Type/plaque véhicule |
| `personnel` | text[] | Liste du personnel embarqué |

#### `agents` — Personnel d'intervention
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `first_name`, `last_name` | text | Nom complet |
| `grade` | text | Grade (`Commandant`, `Lieutenant`, etc.) |
| `type` | text | `police`, `pompier`, `medical` |
| `matricule` | text | Matricule (ex: `PNC-2019-0041`) |
| `phone` | text | Téléphone (+243...) |
| `assigned_unit_id` | uuid | FK → units.id |
| `specialization` | text | Spécialisation |
| `pin_code` | text | Code PIN pour l'app mobile |
| `agent_login_id` | text | Identifiant de connexion app |

#### `health_structures` — Structures sanitaires
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `name` | text | Nom de la structure |
| `type` | text | `hopital`, `centre_sante`, `maternite`, `pharmacie`, etc. |
| `lat/lng` | float8 | Position GPS |
| `address` | text | Adresse |
| `phone` | text | Téléphone |
| `capacity` | int | Capacité totale |
| `available_beds` | int | Lits disponibles |
| `specialties` | text[] | Spécialités médicales |
| `equipment` | text[] | Équipements |
| `is_open` | boolean | Ouvert/fermé |

#### `dispatches` — Assignation d'unités aux incidents
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `incident_id` | uuid | FK → incidents.id |
| `unit_id` | uuid | FK → units.id |
| `dispatched_by` | uuid | FK → profiles.id |
| `status` | text | `dispatched`, `en_route`, `arrived`, `completed` |
| `dispatched_at` | timestamptz | Heure d'envoi |
| `arrived_at` | timestamptz | Heure d'arrivée |
| `completed_at` | timestamptz | Heure de fin |

#### `signalements` — Plaintes et signalements citoyens
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `reference` | text | Code unique |
| `category` | text | 22 catégories (corruption, maltraitance, etc.) |
| `title` | text | Titre |
| `description` | text | Description |
| `citizen_name/phone` | text | Identité déclarant |
| `is_anonymous` | boolean | Signalement anonyme |
| `province`, `ville`, `commune` | text | Localisation administrative |
| `lat/lng` | float8 | GPS |
| `priority` | text | `critique`, `haute`, `moyenne`, `basse` |
| `status` | text | `nouveau`, `en_cours`, `enquete`, `resolu`, `classe`, `transfere` |
| `structure_id` | uuid | FK → health_structures.id (structure visée) |

#### `signalement_media` / `signalement_notes` — Médias et notes associés
- `signalement_media` : pièces jointes (images, vidéos, audios) avec URL Storage
- `signalement_notes` : notes de suivi ajoutées par les opérateurs

#### `citizen_directory` — Annuaire citoyens
| Colonne | Type | Description |
|---------|------|-------------|
| `id` | uuid (PK) | Identifiant |
| `full_name` | text | Nom complet |
| `phone` | text | Téléphone |
| `id_number` | text | Numéro d'identité |
| `date_of_birth` | date | Date de naissance |
| `address` | text | Adresse |
| `call_count` | int | Nombre d'appels passés |
| `last_call_at` | timestamptz | Dernier appel |

#### `sos_responses` — Réponses au questionnaire SOS
- Questions-réponses collectées pendant le triage d'un appel d'urgence
- Liées à `call_history.id` et `incidents.id`

---

## 6. Authentification

### Flux de connexion

```
Login.tsx
  └── supabase.auth.signInWithPassword(email, password)
        └── Session créée → AuthContext.tsx
              └── Récupère le profil depuis profiles (WHERE user_id = auth.uid())
                    └── Redirige vers Index.tsx (dashboard)
```

### Inscription

```
Login.tsx (onglet Inscription)
  └── supabase.auth.signUp(email, password, { full_name })
        └── Trigger SQL handle_new_user() → INSERT profiles automatique
              └── Confirmation email requise (pas d'auto-confirm)
```

### Interface OperatorProfile

```typescript
interface OperatorProfile {
  id: string;          // profiles.id
  userId: string;      // auth.users.id
  firstName: string;
  lastName: string;
  email: string;
  role: "regulateur" | "superviseur" | "admin" | "operateur";
  poste: string;
  matricule: string;
  phone: string;
  avatar?: string;
  dateJoined: Date;
}
```

### Gestion du statut opérateur

Quand un opérateur se connecte :
```sql
UPDATE profiles SET status = 'online', last_seen_at = now() WHERE user_id = auth.uid();
```

Quand il décroche un appel :
```sql
UPDATE profiles SET is_on_call = true, active_call_id = 'xxx' WHERE user_id = auth.uid();
```

---

## 7. Temps réel (Realtime)

### Tables avec Realtime activé

Les tables suivantes sont ajoutées à la publication `supabase_realtime` :

| Table | Événements écoutés | Usage |
|-------|-------------------|-------|
| `incidents` | INSERT, UPDATE | Nouveaux SOS, changements de statut |
| `units` | UPDATE | Positions GPS, changements de statut |
| `call_queue` | INSERT, UPDATE | File d'attente, auto-assignation |
| `operator_calls` | INSERT, UPDATE | Signalisation appels inter-opérateurs |
| `call_transfers` | INSERT, UPDATE | Transferts d'appels |
| `dispatches` | INSERT, UPDATE | Assignations d'unités |
| `signalements` | INSERT, UPDATE | Nouveaux signalements |

### Pattern d'écoute

```typescript
// Exemple : écouter les appels assignés à l'opérateur courant
const channel = supabase
  .channel("my-calls")
  .on("postgres_changes", {
    event: "INSERT",
    schema: "public",
    table: "operator_calls",
    filter: `callee_profile_id=eq.${myProfileId}`,
  }, (payload) => {
    // Afficher l'overlay d'appel entrant
    setIncomingCall(payload.new);
  })
  .subscribe();
```

---

## 8. Système d'appels — Architecture complète

### 8.1 Catégories d'appels

Le système distingue **4 flux d'appels** isolés :

| Catégorie | Code | Origine → Destination | Table de signalisation | Canal Agora |
|-----------|------|-----------------------|-----------------------|-------------|
| **SOS** | `sos` | Citoyen → Centre d'appels | `call_queue` + `incidents` | `incident.reference` |
| **Interne** | `internal` | Opérateur → Opérateur | `operator_calls` | `op-call-{uuid}` |
| **Terrain** | `field` | Centre → Unité mobile | `operator_calls` | `field-{unitId}-{ts}` |
| **Sortant** | `outbound` | Centre → Citoyen | `call_history` | `outbound-{phone}-{ts}` |

### 8.2 Flux SOS (citoyen → centre)

```
┌──────────────┐     ┌──────────────────┐     ┌──────────────────┐
│ App Citoyen  │     │  Supabase DB     │     │ Dashboard Web    │
│ (Flutter)    │     │                  │     │ (React)          │
└──────┬───────┘     └────────┬─────────┘     └────────┬─────────┘
       │                      │                        │
       │ 1. INSERT incidents  │                        │
       │ ────────────────────>│                        │
       │                      │                        │
       │                      │ 2. Trigger:            │
       │                      │ on_incident_created()  │
       │                      │ → INSERT call_queue    │
       │                      │                        │
       │                      │ 3. Realtime INSERT     │
       │                      │ ───────────────────────>│
       │                      │                        │
       │                      │                        │ 4. useCallQueue détecte
       │                      │                        │    l'appel assigné
       │                      │                        │
       │                      │                        │ 5. Sonnerie + Overlay
       │                      │                        │    IncomingCallOverlay
       │                      │                        │
       │                      │ 6. UPDATE call_queue   │
       │                      │ <──────────────────────│ status = "answered"
       │                      │                        │
       │                      │ 7. INSERT call_history │
       │                      │ <──────────────────────│
       │                      │                        │
       │ 8. Agora join()      │                        │ 8. Agora join()
       │ <─────────────────────────────────────────────│
       │                      │                        │
       │ ═══════ Canal Agora (audio/vidéo P2P) ══════ │
       │                      │                        │
       │ 9. Raccrochage       │                        │
       │ ────────────────────>│ UPDATE call_history    │
       │                      │ status = "completed"   │
       │                      │ ended_at = now()       │
```

**Données envoyées par l'app citoyen** (INSERT incidents) :
```json
{
  "reference": "INC-2024-0891",
  "type": "cardiaque",
  "title": "Urgence cardiaque",
  "description": "Douleur thoracique sévère",
  "caller_name": "Jean Mukadi",
  "caller_phone": "+243812345678",
  "location_lat": -4.3250,
  "location_lng": 15.3222,
  "location_address": "Avenue Kasa-Vubu, Kinshasa",
  "commune": "Lingwala",
  "ville": "Kinshasa",
  "province": "Kinshasa",
  "priority": "critical",
  "status": "new"
}
```

### 8.3 Flux Interne (opérateur → opérateur)

```
┌──────────────┐     ┌──────────────────┐     ┌──────────────────┐
│ Opérateur A  │     │  Supabase DB     │     │ Opérateur B      │
│ (appelant)   │     │                  │     │ (appelé)         │
└──────┬───────┘     └────────┬─────────┘     └────────┬─────────┘
       │                      │                        │
       │ 1. INSERT            │                        │
       │ operator_calls       │                        │
       │ status="ringing"     │                        │
       │ ────────────────────>│                        │
       │                      │                        │
       │                      │ 2. Realtime INSERT     │
       │                      │ ───────────────────────>│
       │                      │                        │
       │                      │                        │ 3. Sonnerie +
       │                      │                        │ IncomingOperatorCallOverlay
       │                      │                        │
       │                      │ 4. UPDATE              │
       │                      │ operator_calls         │
       │                      │ status="active"        │
       │                      │ <──────────────────────│ (answerCall)
       │                      │                        │
       │ 5. Realtime UPDATE   │                        │
       │ <────────────────────│                        │
       │                      │                        │
       │ 6. Agora join()      │                        │ 6. Agora join()
       │ (même channel_name)  │                        │ (même channel_name)
       │                      │                        │
       │ ═══════ Canal Agora (audio/vidéo P2P) ══════ │
```

**Données INSERT operator_calls** :
```json
{
  "caller_profile_id": "uuid-operateur-A",
  "callee_profile_id": "uuid-operateur-B",
  "channel_name": "op-call-abc123",
  "call_type": "audio",
  "caller_name": "Lt. Kabongo",
  "status": "ringing"
}
```

### 8.4 Flux Transfert d'appels

```
┌──────────────┐     ┌──────────────────┐     ┌──────────────────┐
│ Opérateur A  │     │  Supabase DB     │     │ Opérateur B      │
│ (expéditeur) │     │                  │     │ (destinataire)   │
└──────┬───────┘     └────────┬─────────┘     └────────┬─────────┘
       │                      │                        │
       │ 1. INSERT            │                        │
       │ call_transfers       │                        │
       │ status="pending"     │                        │
       │ ────────────────────>│                        │
       │                      │                        │
       │                      │ 2. Realtime INSERT     │
       │                      │ ───────────────────────>│
       │                      │                        │
       │                      │                        │ 3. IncomingTransferOverlay
       │                      │                        │    (avec context_data)
       │                      │                        │
       │                      │ CAS A : ACCEPTÉ        │
       │                      │ 4. UPDATE status =     │
       │                      │ "accepted"             │
       │                      │ <──────────────────────│
       │                      │                        │
       │ 5. Notifié via       │                        │ 6. Rejoint le canal Agora
       │ Realtime UPDATE      │                        │    (channel_name du transfert)
       │ → Quitte le canal    │                        │
       │                      │                        │
       │                      │ CAS B : REFUSÉ         │
       │                      │ 4. UPDATE status =     │
       │                      │ "rejected"             │
       │                      │ <──────────────────────│
       │                      │                        │
       │ 5. Toast "refusé"    │                        │
       │ → Conserve l'appel   │                        │
```

**context_data envoyé avec le transfert** :
```json
{
  "callerName": "Jean Mukadi",
  "incidentType": "cardiaque",
  "priority": "critical",
  "lineId": "line-INC-001-1711628400000",
  "callCategory": "sos"
}
```

### 8.5 Flux Terrain (centre → unité mobile)

Ce flux utilise la même mécanique que les appels internes (`operator_calls`), mais avec `call_type = "field"` et un canal spécifique :

```
Centre d'appels → INSERT operator_calls {
  callee_profile_id: agent_profile_id,
  channel_name: "field-{unitId}-{timestamp}",
  call_type: "audio"
}
```

L'app mobile Flutter de l'agent écoute les `operator_calls` via Realtime et affiche une notification push + sonnerie.

### 8.6 Flux Sortant (centre → citoyen)

Pour les rappels de citoyens :

```
Centre → INSERT call_history {
  channel_name: "outbound-{phone}-{timestamp}",
  call_type: "outgoing",
  caller_name: "Centre Étoile Bleue",
  caller_phone: phone_citoyen,
  status: "ringing"
}
```

L'app citoyen Flutter détecte l'appel entrant via Realtime sur `call_history`.

### 8.7 Multi-lignes (useMultiCall)

Le hook `useMultiCall` permet jusqu'à **3 appels simultanés** :

```
Ligne 1 : SOS entrant   [ACTIVE]     🟢 Audio actif
Ligne 2 : Appel interne [ON_HOLD]    🟡 Audio muté
Ligne 3 : Appel terrain [ON_HOLD]    🟡 Audio muté
```

**Règles** :
- Un seul appel peut être `active` à la fois
- Les autres sont automatiquement en `on_hold`
- Le basculement (hold/resume) contrôle `audioTrack.setEnabled()`
- Si une ligne est raccrochée, la première en attente est auto-reprise

**États d'une ligne** : `ringing` → `connecting` → `active` → `on_hold` → `ended`

---

## 9. Intégration Agora RTC

### Configuration

| Paramètre | Valeur |
|-----------|--------|
| App ID | `e2e0e5a6ef0d4ce3b2ab9efad48d62cf` (clé publique) |
| Certificat | Secret `AGORA_APP_CERTIFICATE` (Edge Function) |
| SDK | `agora-rtc-sdk-ng` v4.24 |
| Codec | VP8 |
| Mode | RTC (P2P) |

### Génération de token

```
Client → Edge Function "agora-token"
  └── Body : { channelName, uid: 0, role: "publisher", expireTime: 3600 }
  └── Response : { token, appId, channelName, uid, expiresAt }
```

L'Edge Function utilise `agora-token@2.0.3` (npm) avec `RtcTokenBuilder.buildTokenWithUid()`.

### Hooks Agora

#### `useAgora` — Appels simples (1 seul appel à la fois)
- Utilisé par `AgoraContext` pour les appels vidéo de base
- Gère reconnexion automatique (3 tentatives, backoff exponentiel)
- Monitoring qualité réseau (`network-quality` event)
- Fournit : `joinChannel()`, `leaveChannel()`, `toggleMute()`, `toggleVideo()`

#### `useMultiCall` — Multi-lignes (jusqu'à 3 appels)
- Chaque ligne possède un `IAgoraRTCClient` indépendant
- Isolation audio via `audioTrack.setEnabled(false)` pour le hold
- Auto-hangup si l'interlocuteur quitte (détection `user-left`, délai 3s)
- Monitoring audio continu (niveau en %, échantillonné à 200ms)

### Configuration audio Agora

```typescript
const audioTrack = await AgoraRTC.createMicrophoneAudioTrack({
  AEC: true,   // Annulation d'écho
  AGC: true,   // Contrôle automatique du gain
  ANS: true,   // Suppression du bruit
  encoderConfig: { sampleRate: 48000, stereo: false, bitrate: 64 },
});
```

### Événements Agora gérés

| Événement | Action |
|-----------|--------|
| `user-published` | Auto-subscribe + lecture audio/vidéo |
| `user-unpublished` | Mise à jour liste utilisateurs distants |
| `user-left` | Auto-hangup après 3s si canal vide |
| `connection-state-change` | Log pour debug |
| `network-quality` | Monitoring qualité (useAgora uniquement) |

---

## 10. Composants — Inventaire complet

### Overlays d'appels

| Composant | Déclencheur | Actions |
|-----------|-------------|---------|
| `IncomingCallOverlay` | Appel SOS entrant (call_queue assigné) | Décrocher, Refuser |
| `IncomingOperatorCallOverlay` | Appel inter-opérateur (operator_calls INSERT) | Décrocher, Refuser |
| `OutgoingCallOverlay` | Appel sortant en cours de sonnerie | Annuler |
| `IncomingTransferOverlay` | Transfert d'appel entrant (call_transfers INSERT) | Accepter, Refuser |

### Panels d'appels en cours

| Composant | Usage |
|-----------|-------|
| `FloatingCallWidget` | Widget rétractable en bas de l'écran, affiche les lignes actives avec badges de catégorie |
| `FullscreenCallPanel` | Vue plein écran d'un appel audio avec contrôles complets |
| `VideoCallPanel` | Interface vidéo avec PiP local, contrôles et haut-parleur |
| `MultiCallBar` | Barre de basculement entre lignes |
| `ActiveCallBar` | Barre compacte pour l'appel actif |
| `TranscriptionPanel` | Panneau de transcription temps réel |

### Contrôles disponibles dans les panels d'appels

| Contrôle | Fonction | Implémentation |
|----------|----------|----------------|
| 🎤 Mute | Couper le micro | `audioTrack.setEnabled(false)` |
| 📹 Vidéo | Activer/désactiver caméra | Créer/détruire `videoTrack` |
| ⏸ Hold | Mettre en attente | `audioTrack.setEnabled(false)` + statut |
| 🔊 Speaker | Couper audio distant | `remoteUser.audioTrack.stop()` |
| ⏺ Record | Enregistrement | État local (Cloud Recording non intégré) |
| 📞 Transfert | Transférer l'appel | `TransferCallDialog` |
| ❌ Raccrocher | Terminer l'appel | `client.leave()` + cleanup |

---

## 11. Hooks — Couche métier

### `useSupabaseData.ts` — Accès aux données (883 lignes)

Hook centralisé utilisant TanStack React Query pour toutes les opérations CRUD :

| Export | Table | Opérations | Realtime |
|--------|-------|-----------|----------|
| `useUnits()` | `units` | SELECT, UPDATE, INSERT | ✅ |
| `useIncidents()` | `incidents` | SELECT, UPDATE, INSERT | ✅ |
| `useStructures()` | `health_structures` | SELECT, UPDATE, INSERT, DELETE | ❌ |
| `useAgents()` | `agents` | SELECT, UPDATE, INSERT, DELETE | ❌ |
| `useCitizens()` | `citizen_directory` | SELECT, UPDATE, INSERT | ❌ |
| `useCallHistory()` | `call_history` | SELECT, INSERT, UPDATE | ❌ |
| `useDispatches()` | `dispatches` | SELECT, INSERT, UPDATE | ✅ |
| `useSignalements()` | `signalements` | SELECT, UPDATE, INSERT | ✅ |
| `useProfiles()` | `profiles` | SELECT, UPDATE | ❌ |
| `useSOSResponses()` | `sos_responses` | SELECT, INSERT, UPDATE | ❌ |

### `useCallQueue.ts` — File d'attente (244 lignes)

- Requête triée par priorité (`critical` → `low`)
- Écoute Realtime pour l'auto-assignation
- Callback `onCallAssigned` quand un appel est attribué à l'opérateur
- Fournit `QueueStats` (totalWaiting, criticalWaiting, avgWaitSeconds, etc.)
- Mutations : `answerQueueCall()`, `completeQueueCall()`, `abandonQueueCall()`

### `useOperatorCalls.ts` — Appels inter-opérateurs (298 lignes)

- Écoute Realtime sur `operator_calls` filtré par `callee_profile_id`
- Gère les états : `ringing` → `active` → `ended`
- Met à jour le profil (`is_on_call`, `active_call_id`)
- Fournit : `callOperator()`, `answerCall()`, `endCall()`, `rejectCall()`, `cancelOutgoingCall()`

### `useCallTransfer.ts` — Transferts (218 lignes)

- Écoute Realtime sur `call_transfers` filtré par `to_operator_id`
- Supporte les transferts SOS et internes
- Fournit : `initiateTransfer()`, `acceptTransfer()`, `rejectTransfer()`

### `useMultiCall.ts` — Multi-lignes Agora (625 lignes)

- Gère jusqu'à 3 clients Agora indépendants
- Isolation audio par ligne (hold/resume)
- Auto-hangup sur `user-left`
- Monitoring audio continu (200ms)
- Fournit : `startLine()`, `endLine()`, `holdLine()`, `resumeLine()`, `toggleMute()`, `toggleVideo()`, `playLocalVideo()`, `playRemoteVideo()`, `setRemoteAudioEnabled()`

### `useAgora.ts` — Appels simples (389 lignes)

- Un seul client Agora
- Reconnexion automatique (backoff exponentiel)
- Monitoring qualité réseau
- Utilisé via `AgoraContext` pour les composants vidéo simples

### `useCallSound.ts` — Sonnerie

- Génère une sonnerie via Web Audio API (pas de fichier audio)
- Pattern : bip-bip (440Hz + 554Hz) avec pause
- Fournit : `startRinging()`, `stopRinging()`

### `useCallerGeolocation.ts` — Géolocalisation

- Met à jour `caller_realtime_lat/lng` sur `incidents` en temps réel
- Utilisé pour suivre la position du citoyen pendant l'appel

---

## 12. Edge Functions

### `agora-token` — Génération de tokens Agora

**Endpoint** : `POST /functions/v1/agora-token`

**Body** :
```json
{
  "channelName": "INC-2024-0891",
  "uid": 0,
  "role": "publisher",
  "expireTime": 3600
}
```

**Response** :
```json
{
  "token": "007eJxTYBBb...",
  "appId": "e2e0e5a6ef0d4ce3b2ab9efad48d62cf",
  "channelName": "INC-2024-0891",
  "uid": 0,
  "expiresAt": 1711632000
}
```

**Secret requis** : `AGORA_APP_CERTIFICATE`

### `elevenlabs-scribe-token` — Token transcription

**Endpoint** : `POST /functions/v1/elevenlabs-scribe-token`

**Secret requis** : `ELEVENLABS_API_KEY`

---

## 13. Flux de données par module

### CallCenterModule

```
call_queue (Realtime) → useCallQueue → CallCenterModule
  ├── Liste des appels en attente (triés par priorité)
  ├── Indicateurs (totalWaiting, avgWait, longestWait)
  └── Actions :
      ├── Décrocher → answerQueueCall() → UPDATE call_queue
      │              → INSERT call_history
      │              → startLine() (Agora)
      └── Abandonner → abandonQueueCall() → UPDATE call_queue
```

### DispatchModule

```
incidents (Realtime) → useIncidents → DispatchModule
  ├── Filtrage par statut (new, dispatched, in_progress)
  ├── Sélection d'une unité disponible → useUnits()
  └── Dispatch :
      ├── INSERT dispatches { incident_id, unit_id }
      ├── UPDATE units { status: "dispatched" }
      └── UPDATE incidents { status: "dispatched" }
```

### FleetModule

```
units (Realtime) → useUnits → FleetModule
  ├── CRUD complet
  ├── Recherche par callsign, type, statut
  ├── Télémétrie (batterie, réseau, position)
  └── Lien vers UnitDetailPanel
```

### SignalementsModule

```
signalements (Realtime) → useSignalements → SignalementsModule
  ├── 22 catégories de plaintes
  ├── Filtrage multicritère (province, commune, priorité, statut)
  ├── Médias via signalement_media
  ├── Notes via signalement_notes
  └── Export CSV
```

---

## 14. Interopérabilité Mobile (Flutter)

### Architecture multi-plateforme

```
┌─────────────────────┐     ┌─────────────────────┐     ┌─────────────────────┐
│  App Citoyen        │     │  Backend Supabase    │     │  Dashboard Web      │
│  (Flutter)          │     │  (PostgreSQL +       │     │  (React)            │
│                     │     │   Realtime + Auth    │     │                     │
│  • Appeler SOS      │     │   + Edge Functions   │     │  • Recevoir SOS     │
│  • Signaler         │     │   + Storage)         │     │  • Dispatcher       │
│  • Position GPS     │     │                      │     │  • Communiquer      │
└─────────┬───────────┘     └──────────┬───────────┘     └─────────┬───────────┘
          │                            │                           │
          │ Supabase SDK Flutter       │                           │ Supabase SDK JS
          │ Agora Flutter SDK          │                           │ Agora Web SDK
          │────────────────────────────│───────────────────────────│
                                       │
┌─────────────────────┐                │
│  App Terrain        │                │
│  (Flutter)          │                │
│                     │                │
│  • Recevoir dispatch│                │
│  • Position GPS     │                │
│  • Appels audio     │                │
│  • Mise à jour      │                │
│    statut mission   │                │
└─────────┬───────────┘                │
          │ Supabase SDK Flutter       │
          │ Agora Flutter SDK          │
          │────────────────────────────│
```

### App Citoyen (Flutter) — Ce qu'elle doit envoyer

#### 1. Lancer un SOS

```dart
// INSERT dans la table incidents
await supabase.from('incidents').insert({
  'reference': 'INC-${DateTime.now().millisecondsSinceEpoch}',
  'type': selectedUrgencyType,         // "cardiaque", "traumatisme", etc.
  'title': urgencyTitle,
  'description': description,
  'caller_name': userProfile.fullName,
  'caller_phone': userProfile.phone,
  'location_lat': currentPosition.latitude,
  'location_lng': currentPosition.longitude,
  'location_address': geocodedAddress,
  'commune': commune,
  'ville': ville,
  'province': province,
  'priority': 'critical',              // Par défaut pour SOS
  'status': 'new',
});

// Le trigger on_incident_created() crée automatiquement l'entrée call_queue
// L'opérateur recevra l'appel via Realtime
```

#### 2. Rejoindre le canal Agora (quand l'opérateur décroche)

```dart
// Écouter les changements sur call_queue pour cette incident
supabase
  .channel('my-sos')
  .onPostgresChanges(
    event: PostgresChangeEvent.update,
    schema: 'public',
    table: 'call_queue',
    filter: PostgresChangeFilter(
      type: PostgresChangeFilterType.eq,
      column: 'incident_id',
      value: incidentId,
    ),
    callback: (payload) {
      if (payload.newRecord['status'] == 'answered') {
        // L'opérateur a décroché → rejoindre Agora
        final channelName = payload.newRecord['channel_name'];
        _joinAgoraChannel(channelName);
      }
    },
  )
  .subscribe();
```

#### 3. Mettre à jour la position GPS en temps réel

```dart
// UPDATE incidents pendant l'appel (toutes les 5s)
positionStream.listen((position) async {
  await supabase.from('incidents').update({
    'caller_realtime_lat': position.latitude,
    'caller_realtime_lng': position.longitude,
    'caller_realtime_updated_at': DateTime.now().toIso8601String(),
  }).eq('id', incidentId);
});
```

#### 4. Soumettre un signalement

```dart
// INSERT signalement
final signalementId = await supabase.from('signalements').insert({
  'reference': 'SIG-${DateTime.now().millisecondsSinceEpoch}',
  'category': 'corruption',
  'title': title,
  'description': description,
  'citizen_name': isAnonymous ? null : userName,
  'citizen_phone': isAnonymous ? null : userPhone,
  'is_anonymous': isAnonymous,
  'province': province,
  'ville': ville,
  'commune': commune,
  'lat': position?.latitude,
  'lng': position?.longitude,
  'priority': 'moyenne',
  'status': 'nouveau',
}).select('id').single();

// Upload médias vers Storage
for (final media in mediaFiles) {
  final path = 'signalements/${signalementId['id']}/${media.name}';
  await supabase.storage.from('signalements').upload(path, media.bytes);
  final url = supabase.storage.from('signalements').getPublicUrl(path);
  
  await supabase.from('signalement_media').insert({
    'signalement_id': signalementId['id'],
    'type': media.isImage ? 'image' : media.isVideo ? 'video' : 'audio',
    'url': url,
    'filename': media.name,
  });
}
```

### App Terrain (Flutter) — Ce qu'elle doit envoyer

#### 1. Mettre à jour la position GPS (toutes les 500ms)

```dart
// UPDATE units en continu
positionStream.listen((position) async {
  await supabase.from('units').update({
    'location_lat': position.latitude,
    'location_lng': position.longitude,
    'heading': position.heading.round(),
    'battery': (await Battery().batteryLevel),
    'last_location_update': DateTime.now().toIso8601String(),
  }).eq('id', unitId);
});
```

#### 2. Recevoir un dispatch

```dart
// Écouter les dispatches assignés à cette unité
supabase
  .channel('my-dispatches')
  .onPostgresChanges(
    event: PostgresChangeEvent.insert,
    schema: 'public',
    table: 'dispatches',
    filter: PostgresChangeFilter(
      type: PostgresChangeFilterType.eq,
      column: 'unit_id',
      value: unitId,
    ),
    callback: (payload) {
      // Afficher notification push + détails de la mission
      showDispatchNotification(payload.newRecord);
    },
  )
  .subscribe();
```

#### 3. Mettre à jour le statut de mission

```dart
// Progression de la mission
await supabase.from('dispatches').update({
  'status': 'en_route',    // ou 'arrived', 'completed'
}).eq('id', dispatchId);

await supabase.from('units').update({
  'status': 'en_route',    // ou 'on_scene', 'returning', 'available'
}).eq('id', unitId);
```

#### 4. Recevoir un appel du centre

```dart
// Écouter les appels entrants via operator_calls
supabase
  .channel('incoming-calls')
  .onPostgresChanges(
    event: PostgresChangeEvent.insert,
    schema: 'public',
    table: 'operator_calls',
    filter: PostgresChangeFilter(
      type: PostgresChangeFilterType.eq,
      column: 'callee_profile_id',
      value: agentProfileId,
    ),
    callback: (payload) {
      if (payload.newRecord['status'] == 'ringing') {
        showIncomingCallUI(payload.newRecord);
      }
    },
  )
  .subscribe();

// Décrocher
await supabase.from('operator_calls').update({
  'status': 'active',
  'answered_at': DateTime.now().toIso8601String(),
}).eq('id', callId);

// Rejoindre Agora
_joinAgoraChannel(channelName);
```

### Authentification mobile

Les agents terrain utilisent l'authentification Supabase standard :

```dart
// Connexion agent
final response = await supabase.auth.signInWithPassword(
  email: agentEmail,
  password: agentPassword,
);

// Le profil est automatiquement créé via le trigger handle_new_user()
```

---

## 15. Sécurité (RLS)

### Politique générale

Toutes les tables ont **RLS activé**. Le pattern standard est :

| Opération | Politique |
|-----------|-----------|
| SELECT | `authenticated` → `USING (true)` |
| INSERT | `authenticated` → `WITH CHECK (true)` |
| UPDATE | `authenticated` → `USING (true)` |
| DELETE | Restreint ou interdit selon la table |

### Cas spéciaux

| Table | Particularité |
|-------|---------------|
| `profiles` | UPDATE restreint : `auth.uid() = user_id` (chaque opérateur ne peut modifier que son propre profil) |
| `call_recordings` | Pas d'UPDATE ni DELETE (immutabilité des preuves) |
| `call_transcriptions` | Pas d'UPDATE ni DELETE |
| `signalement_media` | Pas d'UPDATE ni DELETE |

### Recommandations pour la production

1. **Restreindre SELECT** sur `citizen_directory` et `profiles` aux opérateurs authentifiés avec rôle spécifique
2. **Ajouter une table `user_roles`** séparée pour la gestion fine des permissions (admin, superviseur, etc.)
3. **Limiter INSERT** sur `incidents` aux utilisateurs authentifiés avec vérification de quota (anti-spam)

---

## 16. Variables d'environnement & Secrets

### Variables client (Vite)

| Variable | Usage |
|----------|-------|
| `VITE_SUPABASE_URL` | URL du projet Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clé anon (publique) |
| `VITE_SUPABASE_PROJECT_ID` | ID du projet |

### Secrets Edge Functions

| Secret | Usage |
|--------|-------|
| `AGORA_APP_CERTIFICATE` | Certificat Agora pour la génération de tokens |
| `ELEVENLABS_API_KEY` | Clé API ElevenLabs pour la transcription |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé admin (opérations privilégiées) |

### Clés publiques dans le code

| Clé | Fichier | Raison |
|-----|---------|--------|
| Agora App ID | `useAgora.ts`, `useMultiCall.ts` | Clé publique (publishable) |
| Mapbox Token | `MapboxRadar.tsx` | Token d'accès public |

---

## 17. Conventions de code

### Documentation

- **JSDoc** sur tous les hooks, fonctions publiques et interfaces
- **En-têtes de module** avec description, architecture et exemples
- **Commentaires en français** (code en anglais)
- **Suffixe `Ref`** pour les `useRef` contenant des callbacks ou du state synchrone

### Nommage

| Élément | Convention | Exemple |
|---------|-----------|---------|
| Composants | PascalCase | `CallCenterModule` |
| Hooks | camelCase avec `use` | `useMultiCall` |
| Types/Interfaces | PascalCase | `CallLine`, `QueueEntry` |
| Tables DB | snake_case | `call_history`, `operator_calls` |
| Colonnes DB | snake_case | `caller_name`, `is_on_call` |
| Canaux Agora | kebab-case | `op-call-{uuid}` |
| Références incidents | UPPER-kebab | `INC-2024-0891` |

### Patterns architecturaux

1. **Hooks as services** : Toute logique métier est dans les hooks, pas dans les composants
2. **React Query** : Toutes les requêtes DB passent par React Query (cache, invalidation, refetch)
3. **Realtime via canaux** : Supabase Realtime pour la synchronisation, pas de polling
4. **Isolation des clients Agora** : Un `IAgoraRTCClient` par ligne d'appel (useMultiCall)
5. **Refs pour les callbacks** : Les callbacks asynchrones utilisent `useRef` pour accéder à l'état courant

---

## 18. Checklist d'intégration

### Pour un développeur qui reprend le projet

- [ ] Comprendre l'orchestration dans `Index.tsx` (point d'entrée principal)
- [ ] Vérifier les secrets dans les Edge Functions (`AGORA_APP_CERTIFICATE`, `ELEVENLABS_API_KEY`)
- [ ] Tester un appel SOS de bout en bout (INSERT incident → décrochage → Agora)
- [ ] Tester un appel inter-opérateurs (INSERT operator_calls → décrochage → Agora)
- [ ] Tester un transfert d'appel (INSERT call_transfers → acceptation)
- [ ] Vérifier le Realtime sur `call_queue`, `operator_calls`, `call_transfers`
- [ ] Valider les RLS policies pour chaque table

### Pour l'intégration mobile Flutter

- [ ] Configurer le Supabase SDK Flutter avec les mêmes URL et clé anon
- [ ] Implémenter l'INSERT incidents pour les SOS
- [ ] Implémenter l'écoute Realtime de `call_queue` (status → answered)
- [ ] Intégrer le Agora Flutter SDK pour rejoindre les canaux audio/vidéo
- [ ] Implémenter la mise à jour GPS continue sur `units` (app terrain)
- [ ] Implémenter l'écoute des `dispatches` (app terrain)
- [ ] Implémenter l'écoute des `operator_calls` (app terrain, appels du centre)
- [ ] Gérer la transcription via Edge Function `elevenlabs-scribe-token`

### Points d'attention production

- [ ] Implémenter Agora Cloud Recording (actuellement état local uniquement)
- [ ] Ajouter une table `user_roles` pour la gestion des permissions
- [ ] Mettre en place un système anti-spam sur les INSERT incidents
- [ ] Configurer les notifications push (Firebase Cloud Messaging ou OneSignal)
- [ ] Optimiser les requêtes avec des index GeoSpatial sur `lat/lng`
- [ ] Configurer les backups automatiques de la base de données
