# MAP_PERFORMANCE_RUNBOOK.md

## Architecture de chargement carte — Post-optimisation

### Résumé des changements

| Composant | Avant | Après |
|-----------|-------|-------|
| `useCellTowers` | Précharge toute la province (5000 antennes) | Viewport-only, debounce 600ms, abort in-flight, cache borné 20 tuiles |
| `MiniMapbox` | Instance WebGL complète (mapbox-gl) | Image statique Mapbox Static API — zéro GPU |
| `MapboxRadar` dominance | Grille 3000 cells sync sur main thread | Max 1500 cells, `requestIdleCallback`, zoom ≥ 12 requis |
| Modules dashboard | 13 imports eagerly loaded | Lazy-loaded via `React.lazy` + `Suspense` |
| Electron | `show: true` immédiat, pas de crash recovery | `show: false` + `ready-to-show`, crash recovery, GPU throttling |

---

### Règles de zoom pour les couches réseau

| Zoom | Comportement |
|------|-------------|
| < 11 | Aucune requête antenne envoyée |
| 11–13 | Max 200–500 antennes, clusters uniquement |
| 14–15 | Max 1000 antennes, points + labels visibles |
| 16+ | Max 2000 antennes, halos de portée, symboles pylônes |
| < 12 | Dominance opérateur désactivée |
| 12–14 | Dominance : grille max 800 cells |
| 15+ | Dominance : grille max 1500 cells |

---

### Chargement progressif — Flux

```
Viewport moveend (debounce 600ms)
  → Annule requête précédente (AbortController)
  → Vérifie zoom ≥ 11
  → Vérifie cache mémoire (20 tuiles max, TTL 24h)
  → Si miss → fetch edge function opencellid-proxy
  → Merge dédupliqué avec état existant
  → Cap mémoire : max 8000 antennes, troncature FIFO à 6000
```

---

### Contrat d'intégration mobile (Flutter)

1. **Ne jamais précharger** toute la province
2. Charger les antennes uniquement quand la couche réseau est activée **ET** zoom ≥ 11
3. Utiliser le même endpoint `opencellid-proxy` avec `limit` adapté au zoom
4. Libérer les données antennes dès que la couche est désactivée (`setTowers([])`)

---

### Comportement Electron

- Fenêtre masquée au démarrage (`show: false`)
- Affichée uniquement après `ready-to-show` (fallback 8s)
- Crash renderer → rechargement automatique
- GPU compositing désactivé (`--disable-gpu-compositing`) pour machines sensibles
- Heap JS limité à 512 MB (`--max-old-space-size=512`)

---

### Checklist de debug performance

- [ ] Ouvrir DevTools > Performance > Record un pan/zoom sur la carte
- [ ] Vérifier qu'aucun `computeDominanceGrid` ne dépasse 50ms
- [ ] Vérifier que `useCellTowers` n'envoie pas de requêtes à zoom < 11
- [ ] Vérifier que les couches cell tower sont `visibility: none` quand désactivées
- [ ] Vérifier que les `requestAnimationFrame` sont annulés quand les couches sont cachées
- [ ] Vérifier que `MiniMapbox` n'instancie aucun objet `mapboxgl.Map`
- [ ] Console : aucun warning React critique
- [ ] Electron : fenêtre visible en < 5s, pas de blanc au démarrage
