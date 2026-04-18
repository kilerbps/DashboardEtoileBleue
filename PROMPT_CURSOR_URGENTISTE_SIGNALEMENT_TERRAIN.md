# 🚑 Intégration App Urgentiste — Signalement Terrain & Évaluation

> **Fichier de spécification pour Cursor / Anti Gravity**
> Généré le 10/04/2026 — PABX Étoile Bleue

---

## 📋 Résumé des écarts corrigés

| Problème | Avant | Après |
|----------|-------|-------|
| Évaluation médicale terrain | Texte libre concaténé dans `incidents.description` | Table dédiée `incident_assessments` avec colonnes structurées |
| Journal de bord terrain | AsyncStorage local uniquement | Table `dispatch_timeline` synchronisée en temps réel |
| Rapports terrain (field_reports) | Pas de lien dispatch/incident | Colonnes `dispatch_id` et `incident_id` ajoutées |

---

## 1. Table `incident_assessments` — Évaluation médicale structurée

### Schéma

| Colonne | Type | Requis | Défaut | Description |
|---------|------|--------|--------|-------------|
| `id` | UUID | ✅ | auto | PK |
| `dispatch_id` | UUID (FK dispatches) | ✅ | — | Mission liée |
| `incident_id` | UUID (FK incidents) | ❌ | — | Incident lié |
| `assessed_by` | UUID | ✅ | — | `auth.uid()` du secouriste |
| `consciousness_level` | TEXT | ✅ | `'alert'` | Échelle AVPU : `alert`, `voice`, `pain`, `unresponsive` |
| `breathing_status` | TEXT | ✅ | `'normal'` | `normal`, `labored`, `shallow`, `absent` |
| `pulse_status` | TEXT | ❌ | `'normal'` | `normal`, `weak`, `rapid`, `absent` |
| `severity_score` | INTEGER | ✅ | `1` | Score 1 (mineur) → 5 (critique) |
| `injuries_description` | TEXT | ❌ | — | Description libre des blessures |
| `initial_actions` | TEXT | ❌ | — | Actions de premier secours effectuées |
| `evacuation_required` | BOOLEAN | ✅ | `false` | Évacuation vers structure nécessaire ? |
| `evacuation_reason` | TEXT | ❌ | — | Raison si évacuation demandée |
| `vital_signs` | JSONB | ❌ | `{}` | Signes vitaux détaillés (voir format ci-dessous) |
| `notes` | TEXT | ❌ | — | Notes libres |
| `assessed_at` | TIMESTAMPTZ | ✅ | `now()` | Heure de l'évaluation |
| `created_at` | TIMESTAMPTZ | ✅ | `now()` | — |
| `updated_at` | TIMESTAMPTZ | ✅ | `now()` | Auto-update via trigger |

### Format `vital_signs` (JSONB)

```json
{
  "blood_pressure_systolic": 120,
  "blood_pressure_diastolic": 80,
  "heart_rate": 78,
  "respiratory_rate": 16,
  "spo2": 98,
  "temperature": 37.2,
  "glasgow_score": 15,
  "pupil_left": "reactive",
  "pupil_right": "reactive"
}
```

Tous les champs sont **optionnels**. L'app envoie ce qu'elle mesure.

### Code Dart — INSERT

```dart
Future<void> submitAssessment({
  required String dispatchId,
  required String incidentId,
  required String consciousnessLevel,
  required String breathingStatus,
  required int severityScore,
  required bool evacuationRequired,
  String? pulseStatus,
  String? injuriesDescription,
  String? initialActions,
  String? evacuationReason,
  Map<String, dynamic>? vitalSigns,
  String? notes,
}) async {
  final userId = supabase.auth.currentUser!.id;
  
  await supabase.from('incident_assessments').insert({
    'dispatch_id': dispatchId,
    'incident_id': incidentId,
    'assessed_by': userId,
    'consciousness_level': consciousnessLevel,
    'breathing_status': breathingStatus,
    'pulse_status': pulseStatus ?? 'normal',
    'severity_score': severityScore,
    'injuries_description': injuriesDescription,
    'initial_actions': initialActions,
    'evacuation_required': evacuationRequired,
    'evacuation_reason': evacuationReason,
    'vital_signs': vitalSigns ?? {},
    'notes': notes,
    'assessed_at': DateTime.now().toUtc().toIso8601String(),
  });
}
```

### Code Dart — UPDATE (mise à jour en cours de mission)

```dart
Future<void> updateAssessment({
  required String assessmentId,
  int? severityScore,
  bool? evacuationRequired,
  String? evacuationReason,
  Map<String, dynamic>? vitalSigns,
  String? notes,
}) async {
  final updates = <String, dynamic>{};
  if (severityScore != null) updates['severity_score'] = severityScore;
  if (evacuationRequired != null) updates['evacuation_required'] = evacuationRequired;
  if (evacuationReason != null) updates['evacuation_reason'] = evacuationReason;
  if (notes != null) updates['notes'] = notes;
  
  // MERGE vital_signs (ne pas écraser les mesures existantes)
  if (vitalSigns != null && vitalSigns.isNotEmpty) {
    final existing = await supabase
        .from('incident_assessments')
        .select('vital_signs')
        .eq('id', assessmentId)
        .single();
    final merged = {...(existing['vital_signs'] as Map? ?? {}), ...vitalSigns};
    updates['vital_signs'] = merged;
  }
  
  if (updates.isNotEmpty) {
    await supabase
        .from('incident_assessments')
        .update(updates)
        .eq('id', assessmentId);
  }
}
```

---

## 2. Table `dispatch_timeline` — Journal de bord terrain synchronisé

### Schéma

| Colonne | Type | Requis | Défaut | Description |
|---------|------|--------|--------|-------------|
| `id` | UUID | ✅ | auto | PK |
| `dispatch_id` | UUID (FK dispatches) | ✅ | — | Mission liée |
| `incident_id` | UUID (FK incidents) | ❌ | — | Incident lié |
| `event_type` | TEXT | ✅ | `'note'` | Type d'événement (voir enum ci-dessous) |
| `title` | TEXT | ✅ | — | Titre court de l'événement |
| `description` | TEXT | ❌ | — | Détails |
| `metadata` | JSONB | ❌ | `{}` | Données contextuelles |
| `created_by` | UUID | ✅ | — | `auth.uid()` du secouriste |
| `lat` | DOUBLE | ❌ | — | Position GPS au moment de l'événement |
| `lng` | DOUBLE | ❌ | — | Position GPS au moment de l'événement |
| `created_at` | TIMESTAMPTZ | ✅ | `now()` | Horodatage |

### Types d'événements (`event_type`)

| Valeur | Description |
|--------|-------------|
| `status_change` | Changement de statut dispatch (en_route, on_scene, etc.) |
| `assessment` | Évaluation effectuée (lien vers `incident_assessments.id` dans metadata) |
| `care_action` | Action de soin réalisée |
| `note` | Note libre du secouriste |
| `photo` | Photo terrain prise |
| `vitals_update` | Mise à jour des signes vitaux |
| `evacuation_decision` | Décision d'évacuer ou non |
| `hospital_departure` | Départ vers l'hôpital |
| `hospital_arrival` | Arrivée à l'hôpital |
| `patient_handover` | Transfert du patient à l'hôpital |
| `mission_end` | Fin de mission |

### Code Dart — INSERT événement timeline

```dart
Future<void> addTimelineEvent({
  required String dispatchId,
  String? incidentId,
  required String eventType,
  required String title,
  String? description,
  Map<String, dynamic>? metadata,
  double? lat,
  double? lng,
}) async {
  final userId = supabase.auth.currentUser!.id;
  
  await supabase.from('dispatch_timeline').insert({
    'dispatch_id': dispatchId,
    'incident_id': incidentId,
    'event_type': eventType,
    'title': title,
    'description': description,
    'metadata': metadata ?? {},
    'created_by': userId,
    'lat': lat,
    'lng': lng,
  });
}
```

### Automatisation recommandée

À chaque changement de statut dans `updateDispatchStatus()`, **insérer automatiquement** un événement timeline :

```dart
Future<void> updateDispatchStatus(String dispatchId, String newStatus) async {
  // 1. Mise à jour dispatch
  await supabase.from('dispatches').update({
    'status': newStatus,
    'updated_at': DateTime.now().toUtc().toIso8601String(),
  }).eq('id', dispatchId);
  
  // 2. Auto-log dans timeline
  await addTimelineEvent(
    dispatchId: dispatchId,
    incidentId: currentIncidentId,
    eventType: 'status_change',
    title: _statusLabel(newStatus),
    metadata: {'new_status': newStatus, 'previous_status': currentStatus},
    lat: currentPosition?.latitude,
    lng: currentPosition?.longitude,
  );
}

String _statusLabel(String status) {
  switch (status) {
    case 'en_route': return 'En route vers le lieu';
    case 'on_scene': return 'Arrivé sur les lieux';
    case 'en_route_hospital': return 'En route vers l\'hôpital';
    case 'arrived_hospital': return 'Arrivé à l\'hôpital';
    case 'mission_end': return 'Mission terminée';
    default: return 'Statut: $status';
  }
}
```

---

## 3. Table `field_reports` — Signalements matériel/équipement

### Colonnes ajoutées

| Colonne | Type | Description |
|---------|------|-------------|
| `dispatch_id` | UUID (FK dispatches) | Mission en cours lors du signalement (optionnel) |
| `incident_id` | UUID (FK incidents) | Incident lié (optionnel) |

### Catégories existantes à utiliser

Pour les signalements de **panne véhicule / matériel défaillant**, utiliser la table `field_reports` avec ces catégories :

| Catégorie | Description |
|-----------|-------------|
| `panne_vehicule` | Panne du véhicule d'intervention |
| `materiel_defaillant` | Équipement médical défaillant |
| `rupture_stock` | Rupture de consommables |
| `incident_securite` | Incident de sécurité terrain |
| `infrastructure` | Problème route/accès |
| `autre` | Autre signalement |

### Code Dart — Signalement équipement

```dart
Future<void> submitFieldReport({
  required String category,
  required String description,
  required String severity, // low, medium, high, critical
  String? dispatchId,
  String? incidentId,
  String? unitId,
  double? lat,
  double? lng,
}) async {
  final userId = supabase.auth.currentUser!.id;
  
  await supabase.from('field_reports').insert({
    'user_id': userId,
    'category': category,
    'description': description,
    'severity': severity,
    'dispatch_id': dispatchId,
    'incident_id': incidentId,
    'unit_id': unitId,
    'location_lat': lat,
    'location_lng': lng,
    'status': 'new',
  });
}
```

---

## 4. Workflow complet — Séquence d'appels Supabase

```
┌─────────────────────────────────────────────────────────┐
│  MISSION ASSIGNÉE                                        │
│  → dispatch.status = 'dispatched'                        │
│  → timeline: INSERT status_change "Mission assignée"     │
├─────────────────────────────────────────────────────────┤
│  EN ROUTE                                                │
│  → dispatch.status = 'en_route'                          │
│  → active_rescuers.status = 'en_route'                   │
│  → incident.status = 'in_progress'                       │
│  → timeline: INSERT status_change "En route"             │
├─────────────────────────────────────────────────────────┤
│  ARRIVÉE SUR PLACE                                       │
│  → dispatch.status = 'on_scene'                          │
│  → dispatch.arrived_at = now()                           │
│  → active_rescuers.status = 'on_scene'                   │
│  → timeline: INSERT status_change "Arrivé sur les lieux" │
├─────────────────────────────────────────────────────────┤
│  ÉVALUATION PATIENT                                      │
│  → incident_assessments: INSERT (AVPU, respiration, etc.)│
│  → timeline: INSERT assessment "Évaluation effectuée"    │
│    metadata: { assessment_id: "xxx" }                    │
├─────────────────────────────────────────────────────────┤
│  SOINS SUR PLACE (optionnel, répétable)                  │
│  → timeline: INSERT care_action "Immobilisation cervicale"│
│  → timeline: INSERT vitals_update "SpO2: 95%, FC: 88"   │
├─────────────────────────────────────────────────────────┤
│  SI SIGNALEMENT MATÉRIEL                                 │
│  → field_reports: INSERT (panne_vehicule, etc.)          │
│  → timeline: INSERT note "Signalement matériel envoyé"   │
├─────────────────────────────────────────────────────────┤
│  DÉCISION ÉVACUATION                                     │
│  → incident_assessments: UPDATE evacuation_required=true │
│  → timeline: INSERT evacuation_decision                  │
│  → ATTENDRE hospital_status = 'accepted' sur dispatch    │
├─────────────────────────────────────────────────────────┤
│  EN ROUTE HÔPITAL (après acceptation)                    │
│  → dispatch.status = 'en_route_hospital'                 │
│  → active_rescuers.status = 'en_intervention'            │
│  → timeline: INSERT hospital_departure                   │
├─────────────────────────────────────────────────────────┤
│  ARRIVÉE HÔPITAL                                         │
│  → dispatch.status = 'arrived_hospital'                  │
│  → timeline: INSERT hospital_arrival                     │
├─────────────────────────────────────────────────────────┤
│  TRANSFERT PATIENT                                       │
│  → timeline: INSERT patient_handover                     │
│    metadata: { receiving_doctor: "Dr. X", service: "..." }│
├─────────────────────────────────────────────────────────┤
│  FIN DE MISSION                                          │
│  → dispatch.status = 'completed'                         │
│  → dispatch.completed_at = now()                         │
│  → active_rescuers.status = 'active'                     │
│  → incident.status = 'resolved'                          │
│  → timeline: INSERT mission_end "Mission terminée"       │
└─────────────────────────────────────────────────────────┘
```

---

## 5. Abonnement Realtime (côté app urgentiste)

La table `dispatch_timeline` est activée en **Realtime**. Pour écouter les entrées ajoutées par d'autres (ex: note opérateur) :

```dart
final channel = supabase
    .channel('timeline-$dispatchId')
    .onPostgresChanges(
      event: PostgresChangeEvent.insert,
      schema: 'public',
      table: 'dispatch_timeline',
      filter: PostgresChangeFilter(
        type: PostgresChangeFilterType.eq,
        column: 'dispatch_id',
        value: dispatchId,
      ),
      callback: (payload) {
        final newEvent = payload.newRecord;
        // Ajouter à la liste locale pour affichage
        setState(() => timelineEvents.add(TimelineEvent.fromJson(newEvent)));
      },
    )
    .subscribe();
```

---

## 6. Résumé des tables impactées

| Table | Action app urgentiste | Temps réel |
|-------|----------------------|------------|
| `dispatches` | UPDATE status, timestamps | ✅ Déjà activé |
| `incidents` | UPDATE status, resolved_at | ✅ Déjà activé |
| `active_rescuers` | UPSERT position + status | ✅ Déjà activé |
| `incident_assessments` | **INSERT / UPDATE** évaluation | ✅ Nouveau |
| `dispatch_timeline` | **INSERT** événements | ✅ Nouveau |
| `field_reports` | **INSERT** signalements matériel | ❌ Pas critique |

---

## 7. Ce que le Dashboard consomme (côté Lovable)

Le dashboard PABX affichera automatiquement :
- **Timeline en temps réel** dans le panneau de détail dispatch (écoute `dispatch_timeline`)
- **Évaluation structurée** avec les scores AVPU, gravité, signes vitaux dans le détail incident
- **Signalements matériel** dans le module Signalements existant, filtrables par dispatch/incident
- **Tout l'historique** sera visible par les opérateurs, superviseurs et hôpitaux liés

---

## ⚠️ Points d'attention

1. **Ne plus concaténer l'évaluation dans `incidents.description`** — Utiliser `incident_assessments`
2. **Évaluation = 1 par dispatch max** — Si re-évaluation, faire UPDATE pas INSERT
3. **Timeline = append-only** — Ne jamais supprimer/modifier un événement
4. **GPS dans timeline** — Envoyer lat/lng à chaque événement pour traçabilité terrain
5. **Offline-first** — Stocker localement avec Hive, synchroniser dès connectivité retrouvée avec clé d'idempotence sur `id` (UUID généré côté client)
