# Appels Centrale → Mobile (Dashboard → Secouriste)

## Contrat d'intégration pour l'application mobile

> **Version** : 1.0 — Avril 2026  
> **Auteur** : Système PABX Étoile Bleue  
> **Audience** : Équipe Flutter mobile

---

## 1. Vue d'ensemble

Le dashboard (centrale d'appels) peut désormais initier un appel audio/vidéo vers n'importe quel secouriste connecté sur l'application mobile. La signalisation passe par **Supabase Realtime** sur la table `call_history`.

### Flux séquentiel

```
Dashboard                          Supabase                         Mobile
   │                                  │                                │
   │  invoke call-rescuer             │                                │
   │  {target_user_id, call_type}     │                                │
   │ ────────────────────────────────►│                                │
   │                                  │  INSERT call_history           │
   │                                  │  citizen_id=target_auth_uid    │
   │                                  │  status='ringing'              │
   │                                  │  channel_name='CENTRALE-xxx'   │
   │                                  │ ──────────────────────────────►│ Realtime INSERT
   │  ◄──── {channel_name, token} ────│                                │
   │                                  │                                │
   │  joinChannel(token, channel)     │                                │ fetchToken(channel)
   │  ════════════════ Agora RTC ═════════════════════════════════════ │ joinChannel
   │                                  │                                │
   │                                  │  UPDATE status='active'        │
   │                                  │ ◄──────────────────────────────│
   │  Realtime UPDATE ◄──────────────│                                │
   │  UI: "En ligne"                  │                                │
```

---

## 2. Données insérées par le Dashboard

Quand un opérateur clique "Appeler" sur une fiche unité, l'Edge Function `call-rescuer` insère dans `call_history` :

| Colonne | Valeur | Description |
|---------|--------|-------------|
| `channel_name` | `CENTRALE-{profile_id_8chars}-{timestamp}` | Identifiant unique du canal Agora |
| `call_type` | `'audio'` ou `'video'` | Type d'appel (enum) |
| `status` | `'ringing'` | Statut initial |
| `caller_name` | `"Prénom Nom"` de l'opérateur | Nom affiché sur le mobile |
| `citizen_id` | `auth_user_id` du secouriste cible | **Clé de filtrage Realtime** |
| `operator_id` | `users_directory.id` de l'opérateur | ID profil de l'appelant |
| `role` | `'call_center'` / `'admin'` / `'superviseur'` | Rôle de l'appelant |
| `has_video` | `true` / `false` | Flag vidéo |
| `agora_token` | Token RTC généré | Token pour rejoindre le canal |
| `agora_uid` | `0` | UID Agora (wildcard) |
| `incident_id` | UUID ou `null` | Incident lié (optionnel) |

---

## 3. Ce que le mobile doit implémenter

### 3.1 Listener Realtime global

Le mobile doit écouter les **INSERT** sur `call_history` filtrés par `citizen_id = auth.uid()`.

```dart
// Dans AppProvider / MissionProvider — au login
final channel = supabase.channel('incoming-calls')
  .onPostgresChanges(
    event: PostgresChangeEvent.insert,
    schema: 'public',
    table: 'call_history',
    filter: PostgresChangeFilter(
      type: PostgresChangeFilterType.eq,
      column: 'citizen_id',
      value: supabase.auth.currentUser!.id,
    ),
    callback: (payload) {
      final record = payload.newRecord;
      final status = record['status'] as String?;
      if (status == 'ringing') {
        _handleIncomingCall(record);
      }
    },
  )
  .subscribe();
```

### 3.2 Traitement de l'appel entrant

```dart
void _handleIncomingCall(Map<String, dynamic> record) {
  final channelName = record['channel_name'] as String;
  final callId = record['id'] as String;
  final callerName = record['caller_name'] as String? ?? 'Centrale';
  final callType = record['call_type'] as String? ?? 'audio';
  final hasVideo = record['has_video'] as bool? ?? false;

  // Détection : appel de la centrale
  final isFromCentrale = channelName.startsWith('CENTRALE-');
  
  // Naviguer vers l'écran d'appel entrant
  navigatorKey.currentState?.pushNamed(
    '/incoming-call',
    arguments: {
      'callId': callId,
      'channelName': channelName,
      'callerName': callerName,
      'callType': callType,
      'hasVideo': hasVideo,
      'source': isFromCentrale ? 'centrale' : 'rescuer',
    },
  );
}
```

### 3.3 Accepter l'appel (Décrocher)

```dart
Future<void> acceptCall(String callId, String channelName) async {
  // 1. Mettre à jour le statut en base
  await supabase.from('call_history').update({
    'status': 'active',
    'answered_at': DateTime.now().toUtc().toIso8601String(),
  }).eq('id', callId);

  // 2. Récupérer un token Agora frais
  final response = await supabase.functions.invoke('agora-token', body: {
    'channelName': channelName,
    'uid': 0,
    'role': 'publisher',
  });
  final token = response.data['token'] as String;
  final appId = response.data['appId'] as String;

  // 3. Rejoindre le canal Agora
  await agoraEngine.joinChannel(
    token: token,
    channelId: channelName,
    uid: 0,
    options: ChannelMediaOptions(
      channelProfile: ChannelProfileType.channelProfileCommunication,
      clientRoleType: ClientRoleType.clientRoleBroadcaster,
    ),
  );
}
```

### 3.4 Rejeter l'appel

```dart
Future<void> rejectCall(String callId) async {
  await supabase.from('call_history').update({
    'status': 'missed',
    'ended_at': DateTime.now().toUtc().toIso8601String(),
    'ended_by': 'rejected_by_rescuer',
  }).eq('id', callId);
}
```

### 3.5 Raccrocher

```dart
Future<void> hangUp(String callId, String channelName) async {
  await agoraEngine.leaveChannel();
  
  await supabase.from('call_history').update({
    'status': 'completed',
    'ended_at': DateTime.now().toUtc().toIso8601String(),
    'ended_by': 'rescuer',
  }).eq('id', callId);
}
```

### 3.6 Timeout automatique

Si le mobile ne répond pas dans les **45 secondes**, le dashboard marquera l'appel comme `missed` (côté client dashboard). Le mobile devrait aussi implémenter un timeout local :

```dart
// Démarrer un timer de 45s à la réception de l'appel
_ringTimer = Timer(const Duration(seconds: 45), () {
  rejectCall(callId); // Auto-reject si pas de réponse
});
```

---

## 4. Différencier les types d'appels entrants

Le mobile reçoit des appels de **3 sources** différentes. Voici comment les distinguer :

| Source | `channel_name` prefix | `role` dans record | `call_type` |
|--------|----------------------|-------------------|-------------|
| Centrale (dashboard) | `CENTRALE-` | `call_center` / `admin` / `superviseur` | `audio` / `video` |
| Secouriste → Citoyen | `RESCUER-` | `secouriste` / `volontaire` | `audio` / `video` |
| Secouriste → Centrale | `OP-` | `secouriste` / `volontaire` | `internal` |

> **⚠️ IMPORTANT pour `IncomingCallSubscriber.tsx`** :  
> La fonction `isIncomingFromCenter` doit vérifier `call_type IN ('audio', 'video')` **ET** `channel_name.startsWith('CENTRALE-')`.  
> Le dashboard n'utilise **PAS** `outgoing` ni `incoming` pour les appels vers le mobile.  
> Exemple Dart :
> ```dart
> bool isIncomingFromCenter(Map<String, dynamic> record) {
>   final channelName = record['channel_name'] as String? ?? '';
>   final callType = record['call_type'] as String? ?? '';
>   return channelName.startsWith('CENTRALE-') && 
>          (callType == 'audio' || callType == 'video');
> }
> ```

---

## 5. Valeurs de l'enum `call_type`

L'enum `call_type` en base contient désormais **5 valeurs** :

| Valeur | Usage |
|--------|-------|
| `incoming` | Appel SOS citoyen → centrale |
| `outgoing` | Appel sortant générique (legacy) |
| `internal` | Appel inter-opérateurs ou mobile → centrale |
| `audio` | Appel audio direct (centrale → mobile, rescuer → citizen) |
| `video` | Appel vidéo direct (centrale → mobile, rescuer → citizen) |

---

## 6. RLS (Sécurité)

Le mobile (secouriste) peut :
- **SELECT** sur `call_history` : via la policy `call_history_select_operators` (rôles `secouriste`, `volontaire`, `hopital`)
- **SELECT** sur ses propres entrées : via `call_history_select_own` (`citizen_id = auth.uid()`)
- **UPDATE** sur ses propres entrées : via la policy d'update (`citizen_id = auth.uid()`)
- **INSERT** : autorisé pour les rôles `secouriste`, `volontaire`, `hopital`, `citoyen`

**Important** : le mobile utilise `citizen_id = auth.uid()` comme filtre. Ce champ est rempli par le dashboard avec l'`auth_user_id` du secouriste cible.

---

## 7. Edge Functions disponibles

| Fonction | Usage | Auth requise |
|----------|-------|-------------|
| `agora-token` | Générer un token RTC Agora | Non (JWT optionnel) |
| `call-rescuer` | Centrale → Secouriste (nouveau) | Oui (opérateur) |
| `rescuer-call-citizen` | Secouriste → Citoyen | Oui (secouriste) |

---

## 8. Realtime — Configuration requise

La table `call_history` est déjà configurée avec `REPLICA IDENTITY FULL` pour permettre le filtrage serveur sur `citizen_id`. Aucune configuration supplémentaire n'est nécessaire côté base de données.

Le mobile doit s'abonner au canal **au moment du login** et se désabonner au **logout**.

---

## 9. Checklist d'intégration mobile

- [ ] Ajouter le listener Realtime global sur `call_history` (INSERT, filter `citizen_id`)
- [ ] Créer l'écran d'appel entrant (afficher `caller_name`, `call_type`, boutons Accepter/Rejeter)
- [ ] Implémenter `acceptCall()` : UPDATE status → `active`, fetch token, join Agora
- [ ] Implémenter `rejectCall()` : UPDATE status → `missed`
- [ ] Implémenter `hangUp()` : leave Agora, UPDATE status → `completed`
- [ ] Ajouter le timeout de 45s côté mobile
- [ ] Tester avec un appel depuis le dashboard (bouton "Appel Audio" / "Appel Vidéo" dans la fiche unité)
- [ ] Gérer la sonnerie et les permissions micro/caméra au moment de l'appel entrant
