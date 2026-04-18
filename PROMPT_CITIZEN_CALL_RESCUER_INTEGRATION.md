# 📞 Intégration : Appel Citoyen → Équipe Urgentiste Assignée

> **Version** : 1.0  
> **Date** : 2026-04-14  
> **Edge Function** : `citizen-call-rescuer`  
> **Agora App ID** : `e2e0e5a6ef0d4ce3b2ab9efad48d62cf`

---

## 📋 Résumé

Ce document décrit l'intégration de l'appel VoIP (audio/vidéo) initié par un **citoyen/patient** vers **l'équipe de secours assignée** à son urgence en cours. Le citoyen peut appeler directement les urgentistes déployés sur sa mission depuis l'application mobile.

### Flux complet

```
┌─────────────┐    POST /citizen-call-rescuer     ┌──────────────────┐
│   App        │ ──────────────────────────────── ▶│  Edge Function   │
│   Patient    │                                   │                  │
│   (Flutter)  │ ◀──── { token, channel, ... } ───│  1. Vérifie Auth │
│              │                                   │  2. Trouve       │
│              │                                   │     dispatch     │
│              │                                   │  3. Génère token │
│              │                                   │  4. Insert       │
│              │                                   │     call_history │
│              │                                   │  5. Push FCM     │
└──────┬───────┘                                   └──────────────────┘
       │                                                    │
       │  Agora RTC                                         │ Realtime + Push
       │  (audio/vidéo)                                     ▼
       │                                           ┌──────────────────┐
       └──────────────────────────────────────────▶│  App Urgentiste  │
                                                   │  (React-native   │
                                                   │   ou Flutter)    │
                                                   └──────────────────┘
```

---

## 🔌 API — Edge Function `citizen-call-rescuer`

### Endpoint

```
POST /functions/v1/citizen-call-rescuer
```

### Headers

| Header          | Valeur                               |
|-----------------|--------------------------------------|
| `Authorization` | `Bearer <access_token_citoyen>`      |
| `Content-Type`  | `application/json`                   |

### Body (JSON)

| Champ         | Type     | Requis | Description                                                        |
|---------------|----------|--------|--------------------------------------------------------------------|
| `incident_id` | `uuid`   | Non    | ID de l'incident. Si omis, le système trouve automatiquement le dernier incident actif du citoyen. |
| `call_type`   | `string` | Non    | `"audio"` (défaut) ou `"video"`                                    |

### Réponse Succès (200)

```json
{
  "call_id": "uuid",
  "channel_name": "CITIZEN-ab12cd34-1718888000000",
  "token": "007eJxTYBBg...",
  "app_id": "e2e0e5a6ef0d4ce3b2ab9efad48d62cf",
  "uid": 0,
  "call_type": "audio",
  "rescuer_name": "Jean Mukendi",
  "incident_id": "uuid",
  "dispatch_id": "uuid",
  "expires_at": 1718891600
}
```

### Erreurs

| Code | Message                                                          | Cause                                           |
|------|------------------------------------------------------------------|--------------------------------------------------|
| 401  | `Unauthorized`                                                   | Token JWT invalide ou absent                     |
| 404  | `Citizen profile not found`                                      | Pas de profil `users_directory` pour ce user     |
| 404  | `No active incident found for this citizen`                      | Aucun incident actif                             |
| 403  | `Incident not found or does not belong to this citizen`          | `incident_id` ne correspond pas                  |
| 404  | `No rescuer team is currently dispatched for your emergency`     | Pas de dispatch actif pour cet incident          |
| 404  | `No rescuer found for the dispatched unit`                       | Unité assignée mais aucun agent trouvé           |

### Logique interne

1. **Authentification** : Vérifie le JWT du citoyen via `auth.getUser()`
2. **Résolution de l'incident** : Si `incident_id` n'est pas fourni, cherche le dernier incident actif du citoyen
3. **Recherche du dispatch** : Trouve le dispatch actif (`dispatched`, `en_route`, `on_scene`, `en_route_hospital`, `arrived_hospital`)
4. **Résolution du secouriste** : Identifie le(s) secouriste(s) assigné(s) à l'unité
5. **Génération Agora** : Canal préfixé `CITIZEN-`, token valide 1h
6. **Signalisation** : Insert dans `call_history` (role = `"citoyen"`)
7. **Push FCM** : Notification envoyée à **tous** les secouristes de l'unité

---

## 📱 Intégration Flutter — Application Patient

### 1. Service d'appel vers l'urgentiste

```dart
// lib/services/call_rescuer_service.dart

import 'package:supabase_flutter/supabase_flutter.dart';

class CallRescuerService {
  final _supabase = Supabase.instance.client;

  /// Appelle l'équipe urgentiste assignée à l'incident actif du citoyen.
  /// Si [incidentId] est null, le backend trouve automatiquement le dernier incident.
  Future<CallRescuerResponse> callMyRescuerTeam({
    String? incidentId,
    String callType = 'audio',
  }) async {
    final response = await _supabase.functions.invoke(
      'citizen-call-rescuer',
      body: {
        if (incidentId != null) 'incident_id': incidentId,
        'call_type': callType,
      },
    );

    if (response.status != 200) {
      final error = response.data['error'] ?? 'Unknown error';
      throw CallRescuerException(error, response.status);
    }

    return CallRescuerResponse.fromJson(response.data);
  }
}

class CallRescuerResponse {
  final String callId;
  final String channelName;
  final String token;
  final String appId;
  final int uid;
  final String callType;
  final String rescuerName;
  final String incidentId;
  final String dispatchId;
  final int expiresAt;

  CallRescuerResponse({
    required this.callId,
    required this.channelName,
    required this.token,
    required this.appId,
    required this.uid,
    required this.callType,
    required this.rescuerName,
    required this.incidentId,
    required this.dispatchId,
    required this.expiresAt,
  });

  factory CallRescuerResponse.fromJson(Map<String, dynamic> json) {
    return CallRescuerResponse(
      callId: json['call_id'],
      channelName: json['channel_name'],
      token: json['token'],
      appId: json['app_id'],
      uid: json['uid'],
      callType: json['call_type'],
      rescuerName: json['rescuer_name'] ?? '',
      incidentId: json['incident_id'],
      dispatchId: json['dispatch_id'],
      expiresAt: json['expires_at'],
    );
  }
}

class CallRescuerException implements Exception {
  final String message;
  final int statusCode;
  CallRescuerException(this.message, this.statusCode);

  @override
  String toString() => 'CallRescuerException($statusCode): $message';
}
```

### 2. Provider / State Management

```dart
// lib/providers/citizen_call_provider.dart

import 'package:flutter/material.dart';
import 'package:agora_rtc_engine/agora_rtc_engine.dart';
import '../services/call_rescuer_service.dart';

enum CitizenCallState { idle, calling, ringing, active, ended, error }

class CitizenCallProvider extends ChangeNotifier {
  final CallRescuerService _service = CallRescuerService();

  CitizenCallState _state = CitizenCallState.idle;
  CitizenCallState get state => _state;

  String? _errorMessage;
  String? get errorMessage => _errorMessage;

  CallRescuerResponse? _callData;
  CallRescuerResponse? get callData => _callData;

  RtcEngine? _agoraEngine;
  bool _isMuted = false;
  bool get isMuted => _isMuted;

  bool _isSpeakerOn = true;
  bool get isSpeakerOn => _isSpeakerOn;

  bool _remoteUserJoined = false;
  bool get remoteUserJoined => _remoteUserJoined;

  /// Lance l'appel vers l'équipe urgentiste
  Future<void> callRescuerTeam({
    String? incidentId,
    String callType = 'audio',
  }) async {
    if (_state == CitizenCallState.calling || _state == CitizenCallState.active) {
      return; // Prevent double calls
    }

    _state = CitizenCallState.calling;
    _errorMessage = null;
    notifyListeners();

    try {
      // 1. Call the edge function
      _callData = await _service.callMyRescuerTeam(
        incidentId: incidentId,
        callType: callType,
      );

      _state = CitizenCallState.ringing;
      notifyListeners();

      // 2. Initialize Agora
      await _initAgora(_callData!);
    } catch (e) {
      _state = CitizenCallState.error;
      _errorMessage = e.toString();
      notifyListeners();
    }
  }

  Future<void> _initAgora(CallRescuerResponse data) async {
    _agoraEngine = createAgoraRtcEngine();
    await _agoraEngine!.initialize(RtcEngineContext(
      appId: data.appId,
      channelProfile: ChannelProfileType.channelProfileCommunication,
    ));

    _agoraEngine!.registerEventHandler(RtcEngineEventHandler(
      onJoinChannelSuccess: (connection, elapsed) {
        debugPrint('[CitizenCall] Joined channel: ${connection.channelId}');
      },
      onUserJoined: (connection, remoteUid, elapsed) {
        debugPrint('[CitizenCall] Rescuer joined: $remoteUid');
        _remoteUserJoined = true;
        _state = CitizenCallState.active;
        notifyListeners();

        // Update call_history status to 'active'
        _updateCallStatus('active');
      },
      onUserOffline: (connection, remoteUid, reason) {
        debugPrint('[CitizenCall] Rescuer left: $remoteUid');
        _remoteUserJoined = false;
        notifyListeners();
        // Don't auto-hangup — rescuer might reconnect
      },
      onError: (err, msg) {
        debugPrint('[CitizenCall] Agora error: $err - $msg');
      },
    ));

    await _agoraEngine!.enableAudio();
    if (data.callType == 'video') {
      await _agoraEngine!.enableVideo();
    }
    await _agoraEngine!.setEnableSpeakerphone(true);

    await _agoraEngine!.joinChannel(
      token: data.token,
      channelId: data.channelName,
      uid: data.uid,
      options: const ChannelMediaOptions(
        autoSubscribeAudio: true,
        autoSubscribeVideo: true,
        publishMicrophoneTrack: true,
        clientRoleType: ClientRoleType.clientRoleBroadcaster,
      ),
    );
  }

  /// Raccrocher
  Future<void> hangUp() async {
    try {
      await _agoraEngine?.leaveChannel();
      await _agoraEngine?.release();
      _agoraEngine = null;
    } catch (_) {}

    _state = CitizenCallState.ended;
    _remoteUserJoined = false;
    notifyListeners();

    // Update call_history
    await _updateCallStatus(_remoteUserJoined ? 'completed' : 'missed');
  }

  /// Toggle mute
  void toggleMute() {
    _isMuted = !_isMuted;
    _agoraEngine?.muteLocalAudioStream(_isMuted);
    notifyListeners();
  }

  /// Toggle speaker
  void toggleSpeaker() {
    _isSpeakerOn = !_isSpeakerOn;
    _agoraEngine?.setEnableSpeakerphone(_isSpeakerOn);
    notifyListeners();
  }

  Future<void> _updateCallStatus(String status) async {
    if (_callData == null) return;
    try {
      await Supabase.instance.client
          .from('call_history')
          .update({
            'status': status,
            if (status == 'active') 'answered_at': DateTime.now().toIso8601String(),
            if (status == 'completed' || status == 'missed')
              'ended_at': DateTime.now().toIso8601String(),
          })
          .eq('id', _callData!.callId);
    } catch (e) {
      debugPrint('[CitizenCall] Failed to update status: $e');
    }
  }

  @override
  void dispose() {
    _agoraEngine?.leaveChannel();
    _agoraEngine?.release();
    super.dispose();
  }
}
```

### 3. Widget d'appel (écran patient)

```dart
// lib/widgets/call_rescuer_button.dart

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/citizen_call_provider.dart';

class CallRescuerButton extends StatelessWidget {
  final String? incidentId;

  const CallRescuerButton({super.key, this.incidentId});

  @override
  Widget build(BuildContext context) {
    return Consumer<CitizenCallProvider>(
      builder: (context, provider, _) {
        final isActive = provider.state == CitizenCallState.calling ||
                         provider.state == CitizenCallState.ringing ||
                         provider.state == CitizenCallState.active;

        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Bouton principal
            ElevatedButton.icon(
              onPressed: isActive
                  ? null
                  : () => provider.callRescuerTeam(incidentId: incidentId),
              icon: const Icon(Icons.phone, size: 28),
              label: Text(
                isActive ? 'Appel en cours...' : 'Appeler mon équipe de secours',
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              style: ElevatedButton.styleFrom(
                backgroundColor: isActive ? Colors.grey : Colors.green.shade700,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 16),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
              ),
            ),

            // Info secouriste
            if (provider.callData != null && isActive)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  '🚑 ${provider.callData!.rescuerName}',
                  style: TextStyle(
                    color: Colors.green.shade800,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),

            // Erreur
            if (provider.state == CitizenCallState.error)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  provider.errorMessage ?? 'Erreur inconnue',
                  style: const TextStyle(color: Colors.red, fontSize: 13),
                ),
              ),
          ],
        );
      },
    );
  }
}
```

### 4. Écran d'appel en cours

```dart
// lib/screens/citizen_call_screen.dart

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/citizen_call_provider.dart';

class CitizenCallScreen extends StatelessWidget {
  const CitizenCallScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Consumer<CitizenCallProvider>(
      builder: (context, provider, _) {
        return Scaffold(
          backgroundColor: Colors.black87,
          body: SafeArea(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Spacer(),

                // Status
                Icon(
                  provider.state == CitizenCallState.active
                      ? Icons.phone_in_talk
                      : Icons.phone_forwarded,
                  size: 80,
                  color: Colors.green,
                ),
                const SizedBox(height: 24),

                Text(
                  provider.callData?.rescuerName ?? 'Équipe de secours',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 8),

                Text(
                  _statusLabel(provider.state),
                  style: TextStyle(
                    color: Colors.white.withOpacity(0.7),
                    fontSize: 16,
                  ),
                ),

                const Spacer(),

                // Controls
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                  children: [
                    // Mute
                    _CallButton(
                      icon: provider.isMuted ? Icons.mic_off : Icons.mic,
                      label: provider.isMuted ? 'Unmute' : 'Mute',
                      onTap: provider.toggleMute,
                      color: provider.isMuted ? Colors.red : Colors.white24,
                    ),

                    // Hang up
                    _CallButton(
                      icon: Icons.call_end,
                      label: 'Raccrocher',
                      onTap: () {
                        provider.hangUp();
                        Navigator.of(context).pop();
                      },
                      color: Colors.red,
                      size: 72,
                    ),

                    // Speaker
                    _CallButton(
                      icon: provider.isSpeakerOn
                          ? Icons.volume_up
                          : Icons.volume_off,
                      label: 'Haut-parleur',
                      onTap: provider.toggleSpeaker,
                      color:
                          provider.isSpeakerOn ? Colors.blue : Colors.white24,
                    ),
                  ],
                ),

                const SizedBox(height: 48),
              ],
            ),
          ),
        );
      },
    );
  }

  String _statusLabel(CitizenCallState state) {
    switch (state) {
      case CitizenCallState.calling:
        return 'Connexion...';
      case CitizenCallState.ringing:
        return 'Sonnerie en cours...';
      case CitizenCallState.active:
        return 'Appel en cours';
      case CitizenCallState.ended:
        return 'Appel terminé';
      case CitizenCallState.error:
        return 'Erreur';
      default:
        return '';
    }
  }
}

class _CallButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color color;
  final double size;

  const _CallButton({
    required this.icon,
    required this.label,
    required this.onTap,
    required this.color,
    this.size = 56,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        GestureDetector(
          onTap: onTap,
          child: CircleAvatar(
            radius: size / 2,
            backgroundColor: color,
            child: Icon(icon, color: Colors.white, size: size * 0.45),
          ),
        ),
        const SizedBox(height: 8),
        Text(label, style: const TextStyle(color: Colors.white70, fontSize: 12)),
      ],
    );
  }
}
```

---

## 📱 Intégration App Urgentiste (React-native ou Flutter)

### Réception de l'appel (Realtime Listener)

L'application urgentiste écoute les INSERT dans `call_history` où `citizen_id` correspond à son propre `auth_user_id`. Un appel citoyen est identifié par le préfixe `CITIZEN-` dans le `channel_name`.

#### Flutter (urgentiste)

```dart
// lib/services/incoming_citizen_call_listener.dart

import 'package:supabase_flutter/supabase_flutter.dart';

class IncomingCitizenCallListener {
  final _supabase = Supabase.instance.client;
  RealtimeChannel? _channel;

  void startListening({
    required String myAuthUserId,
    required Function(Map<String, dynamic> callRecord) onIncomingCall,
  }) {
    _channel = _supabase
        .channel('citizen-calls-to-me')
        .onPostgresChanges(
          event: PostgresChangeEvent.insert,
          schema: 'public',
          table: 'call_history',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'citizen_id',
            value: myAuthUserId,
          ),
          callback: (payload) {
            final record = payload.newRecord;
            final channelName = record['channel_name'] as String? ?? '';
            final status = record['status'] as String? ?? '';

            // Filtrer : appels citoyen entrants en sonnerie uniquement
            if (channelName.startsWith('CITIZEN-') && status == 'ringing') {
              onIncomingCall(record);
            }
          },
        )
        .subscribe();
  }

  void stopListening() {
    _channel?.unsubscribe();
    _channel = null;
  }
}
```

#### React-native (urgentiste)

```typescript
// src/hooks/useIncomingCitizenCalls.ts

import { useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase';

interface IncomingCitizenCall {
  id: string;
  channel_name: string;
  caller_name: string;
  call_type: 'audio' | 'video';
  has_video: boolean;
  agora_token: string;
  agora_uid: number;
  incident_id: string;
}

export function useIncomingCitizenCalls(
  myAuthUserId: string | undefined,
  onIncomingCall: (call: IncomingCitizenCall) => void,
) {
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const handleInsert = useCallback(
    (payload: any) => {
      const record = payload.new;
      if (
        record.channel_name?.startsWith('CITIZEN-') &&
        record.status === 'ringing'
      ) {
        onIncomingCall(record as IncomingCitizenCall);
      }
    },
    [onIncomingCall],
  );

  useEffect(() => {
    if (!myAuthUserId) return;

    const channel = supabase
      .channel('citizen-calls-to-me')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'call_history',
          filter: `citizen_id=eq.${myAuthUserId}`,
        },
        handleInsert,
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      channel.unsubscribe();
    };
  }, [myAuthUserId, handleInsert]);
}
```

### Répondre à l'appel (urgentiste)

```typescript
// React-native — answer incoming citizen call

import AgoraRtcEngine from 'react-native-agora';

async function answerCitizenCall(call: IncomingCitizenCall) {
  // 1. Update call status to 'active'
  await supabase
    .from('call_history')
    .update({
      status: 'active',
      answered_at: new Date().toISOString(),
    })
    .eq('id', call.id);

  // 2. Join Agora channel
  const engine = await AgoraRtcEngine.create(call.agora_uid.toString());
  // ... (configure and join same as existing rescuer call handling)
  await engine.joinChannel(call.agora_token, call.channel_name, null, 0);
}
```

```dart
// Flutter — answer incoming citizen call

Future<void> answerCitizenCall(Map<String, dynamic> callRecord) async {
  final callId = callRecord['id'];
  final channelName = callRecord['channel_name'];
  final token = callRecord['agora_token'];
  final hasVideo = callRecord['has_video'] == true;

  // 1. Update status
  await Supabase.instance.client
      .from('call_history')
      .update({
        'status': 'active',
        'answered_at': DateTime.now().toIso8601String(),
      })
      .eq('id', callId);

  // 2. Init Agora & join
  final engine = createAgoraRtcEngine();
  await engine.initialize(const RtcEngineContext(
    appId: 'e2e0e5a6ef0d4ce3b2ab9efad48d62cf',
    channelProfile: ChannelProfileType.channelProfileCommunication,
  ));

  await engine.enableAudio();
  if (hasVideo) await engine.enableVideo();

  await engine.joinChannel(
    token: token,
    channelId: channelName,
    uid: 0,
    options: const ChannelMediaOptions(
      autoSubscribeAudio: true,
      autoSubscribeVideo: true,
      publishMicrophoneTrack: true,
      clientRoleType: ClientRoleType.clientRoleBroadcaster,
    ),
  );
}
```

---

## 🔔 Push Notification (arrière-plan)

L'Edge Function envoie une notification push FCM à **tous les secouristes de l'unité assignée**. Le payload FCM contient :

```json
{
  "citizen_id": "<rescuer_auth_id>",
  "channel_name": "CITIZEN-ab12cd34-1718888000000",
  "caller_name": "Marie Kalala",
  "call_id": "uuid"
}
```

L'application urgentiste doit gérer cette notification de la même manière que les appels de la centrale (préfixe `CENTRALE-`), en affichant un écran d'appel entrant avec les options « Répondre » et « Rejeter ».

---

## 🗄️ Schéma `call_history` — Record créé

| Champ            | Valeur                                                     |
|------------------|------------------------------------------------------------|
| `channel_name`   | `CITIZEN-{incident_id[0:8]}-{timestamp}`                   |
| `call_type`      | `audio` ou `video`                                         |
| `status`         | `ringing` → `active` → `completed` / `missed`              |
| `caller_name`    | Nom du citoyen                                              |
| `caller_phone`   | Téléphone du citoyen (si renseigné)                         |
| `citizen_id`     | `auth_user_id` du secouriste principal (destinataire)       |
| `incident_id`    | UUID de l'incident lié                                      |
| `operator_id`    | `users_directory.id` du citoyen (initiateur)                |
| `role`           | `"citoyen"`                                                 |
| `agora_token`    | Token Agora (valide 1h)                                     |
| `agora_uid`      | `0`                                                         |

---

## 📐 Identification des préfixes de canal

| Préfixe      | Initiateur      | Destinataire    | Description                          |
|--------------|-----------------|-----------------|--------------------------------------|
| `SOS-`       | Citoyen         | Centre d'appels | Appel d'urgence SOS                  |
| `CENTRALE-`  | Opérateur       | Secouriste      | Appel de la centrale vers le terrain |
| `RESCUER-`   | Secouriste      | Citoyen         | Appel du secouriste vers le citoyen  |
| `CITIZEN-`   | **Citoyen**     | **Secouriste**  | **Appel du citoyen vers son équipe** |

---

## ✅ Conditions pour que l'appel fonctionne

1. Le citoyen doit avoir un **incident actif** (statut: `new`, `pending`, `in_progress`, `dispatched`, `en_route`, `on_scene`)
2. Un **dispatch actif** doit exister pour cet incident (statut: `dispatched` → `arrived_hospital`)
3. Au moins un **secouriste** doit être assigné à l'unité déployée
4. Le secouriste doit avoir l'**application ouverte** OU un **FCM token** valide pour recevoir la notification push

---

## 🧪 Test rapide

```bash
# Depuis le terminal (avec un token citoyen valide)
curl -X POST \
  https://npucuhlvoalcbwdfedae.supabase.co/functions/v1/citizen-call-rescuer \
  -H "Authorization: Bearer <CITIZEN_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"call_type": "audio"}'
```
