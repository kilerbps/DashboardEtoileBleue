# PABX Étoile Bleue — Centre de Gestion des Urgences Sanitaires

**Ministère de la Santé Publique, Hygiène et Prévoyance Sociale — RDC**

Système de commandement des urgences sanitaires pour la République Démocratique du Congo. Gère les appels SOS, le dispatch d'unités d'intervention, la flotte mobile, les structures sanitaires, les agents, les signalements citoyens et les analytiques opérationnelles.

## Documentation technique

Voir **[FIREBASE_INTEGRATION.md](./FIREBASE_INTEGRATION.md)** pour la documentation complète :
- Architecture et inventaire des composants
- Modèle de données TypeScript
- 12 collections Firestore avec schémas détaillés
- Points d'intégration Firebase par composant
- Intégration Google Maps et Agora WebRTC
- Cloud Functions requises
- Règles de sécurité Firestore
- Checklist d'intégration

## Architecture

```
src/
├── components/
│   ├── dashboard/        # 18 modules opérationnels
│   └── ui/               # Composants shadcn/ui (Radix)
├── contexts/
│   └── AuthContext.tsx    # Authentification opérateur
├── data/
│   └── mockData.ts       # Types + données simulées → Firebase
├── hooks/
│   └── useCallSound.ts   # Son d'alerte SOS (Web Audio API)
├── lib/
│   ├── radarMarkers.ts   # Normalisation marqueurs carte
│   └── utils.ts          # Utilitaires
├── pages/
│   ├── Index.tsx          # Orchestrateur d'état principal
│   └── Login.tsx          # Connexion opérateur
└── index.css              # Design tokens Carbon (HSL)
```

## Stack

- React 18 + TypeScript 5 + Vite 5
- Tailwind CSS 3 (thème Carbon Design)
- shadcn/ui (Radix) + recharts + react-resizable-panels
- IBM Plex Sans (@fontsource)
- Backend cible : Firebase (Firestore, Auth, Storage, Cloud Functions)
