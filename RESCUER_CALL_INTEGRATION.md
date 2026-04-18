# Intégration Mobile — Appels Urgentiste ↔ Citoyen (Agora RTC)

## Vue d'ensemble

Ce document décrit l'intégration Flutter pour permettre aux urgentistes (secouristes) d'initier des appels audio/vidéo vers les citoyens après réception d'une alerte de dispatch. Le système repose sur **Agora RTC SDK** pour le transport média et **Supabase Realtime** pour la signalisation.

---

## Architecture de signalisation

```
┌─────────────────┐         ┌──────────────────┐         ┌─────────────────┐
│  App Urgentiste  │────────▶│  Edge Function   │────────▶│  App Citoyen    │
│  (Flutter)       │  HTTP   │  rescuer-call-   │ INSERT  │  (Flutter)      │
│                  │  POST   │  citizen          │ call_   │                 │
│  Agora Join ◀───┤         │                  │ history │  Realtime ◀─────┤
└─────────────────┘         └──────────────────┘         └─────────────────┘
        │                                                         │
        │              ┌──────────────┐                           │
        └──────────────│  Agora RTC   │───────────────────────────┘
                       │  Cloud       │
                       └──────────────┘
```

### Flux complet

1. **Urgentiste** reçoit une notification de dispatch (table `notifications`)
2. **Urgentiste** appuie sur "Appeler le citoyen" dans l'écran d'intervention
3. **App urgentiste** → `POST /functions/v1/rescuer-call-citizen`
4. **Edge Function** :
   - Vérifie l'authentification JWT
   - Crée un canal Agora unique (`RESCUER-{incident_id}-{timestamp}`)
   - Génère un token Agora (publisher, 1h d'expiration)
   - Insère dans `call_history` avec `status: 'ringing'`, `citizen_id`, `call_type`
   - Retourne `{ call_id, channel_name, token, app_id, uid, call_type }`
5. **App urgentiste** rejoint le canal Agora avec le token reçu
6. **App citoyen** détecte l'appel entrant via Supabase Realtime (filtre `citizen_id`)
7. **App citoyen** récupère un token Agora via `POST /functions/v1/agora-token`
8. **App citoyen** rejoint le canal → communication établie

---

## 1. Côté Urgentiste (Appelant)

### 1.1. Service d'appel

```dart
// lib/services/rescuer_call_service.dart

import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:agora_rtc_engine/agora_rtc_engine.dart';

class RescuerCallService {
  final _supabase = Supabase.instance.client;
  RtcEngine? _engine;
  
  String? currentCallId;
  String? currentChannelName;

  /// Initier un appel vers un citoyen
  /// [incidentId] - ID de l'incident associé
  /// [citizenId] - ID du citoyen (users_directory.id)
  /// [callType] - 'audio' ou 'video'
  Future<Map<String, dynamic>> initiateCall({
    required String incidentId,
    required String citizenId,
    String callType = 'audio',
  }) async {
    // 1. Appeler l'Edge Function
    final response = await _supabase.functions.invoke(
      'rescuer-call-citizen',
      body: {
        'incident_id': incidentId,
        'citizen_id': citizenId,
        'call_type': callType,
      },
    );

    if (response.status != 200) {
      throw Exception('Échec de l\'initiation: ${response.data['error']}');
    }

    final data = response.data;
    currentCallId = data['call_id'];
    currentChannelName = data['channel_name'];

    // 2. Initialiser Agora
    await _initAgora(
      appId: data['app_id'],
      token: data['token'],
      channelName: data['channel_name'],
      uid: data['uid'],
      isVideo: callType == 'video',
    );

    return data;
  }

  Future<void> _initAgora({
    required String appId,
    required String token,
    required String channelName,
    required int uid,
    required bool isVideo,
  }) async {
    _engine = createAgoraRtcEngine();
    await _engine!.initialize(RtcEngineContext(appId: appId));

    // Callbacks
    _engine!.registerEventHandler(RtcEngineEventHandler(
      onJoinChannelSuccess: (connection, elapsed) {
        print('[Agora] Rejoint le canal: ${connection.channelId}');
      },
      onUserJoined: (connection, remoteUid, elapsed) {
        print('[Agora] Citoyen connecté: $remoteUid');
        // Le citoyen a répondu → mettre à jour le statut
        _updateCallStatus('active');
      },
      onUserOffline: (connection, remoteUid, reason) {
        print('[Agora] Citoyen déconnecté: $remoteUid');
        // Le citoyen a raccroché
        endCall();
      },
      onError: (err, msg) {
        print('[Agora] Erreur: $err - $msg');
      },
    ));

    // Configuration audio
    await _engine!.enableAudio();
    await _engine!.setAudioProfile(
      profile: AudioProfileType.audioProfileSpeechStandard,
      scenario: AudioScenarioType.audioScenarioDefault,
    );

    // Configuration vidéo si nécessaire
    if (isVideo) {
      await _engine!.enableVideo();
      await _engine!.startPreview();
    }

    // Rejoindre le canal
    await _engine!.joinChannel(
      token: token,
      channelId: channelName,
      uid: uid,
      options: const ChannelMediaOptions(
        autoSubscribeAudio: true,
        autoSubscribeVideo: true,
        publishMicrophoneTrack: true,
        publishCameraTrack: true,
        clientRoleType: ClientRoleType.clientRoleBroadcaster,
      ),
    );
  }

  /// Raccrocher l'appel
  Future<void> endCall() async {
    await _engine?.leaveChannel();
    await _engine?.release();
    _engine = null;

    if (currentCallId != null) {
      await _updateCallStatus('completed');
    }

    currentCallId = null;
    currentChannelName = null;
  }

  /// Basculer mute/unmute
  Future<void> toggleMute(bool muted) async {
    await _engine?.muteLocalAudioStream(muted);
  }

  /// Basculer caméra on/off
  Future<void> toggleVideo(bool enabled) async {
    if (enabled) {
      await _engine?.enableVideo();
      await _engine?.startPreview();
    } else {
      await _engine?.stopPreview();
      await _engine?.disableVideo();
    }
  }

  /// Basculer haut-parleur
  Future<void> toggleSpeaker(bool enabled) async {
    await _engine?.setEnableSpeakerphone(enabled);
  }

  Future<void> _updateCallStatus(String status) async {
    if (currentCallId == null) return;
    
    final updates = <String, dynamic>{'status': status};
    if (status == 'active') {
      updates['answered_at'] = DateTime.now().toUtc().toIso8601String();
    } else if (status == 'completed') {
      updates['ended_at'] = DateTime.now().toUtc().toIso8601String();
      updates['ended_by'] = 'rescuer';
    }

    await _supabase
        .from('call_history')
        .update(updates)
        .eq('id', currentCallId!);
  }
}
```

### 1.2. UI d'appel urgentiste

```dart
// lib/screens/rescuer_call_screen.dart

import 'package:flutter/material.dart';
import 'package:agora_rtc_engine/agora_rtc_engine.dart';

class RescuerCallScreen extends StatefulWidget {
  final String incidentId;
  final String citizenId;
  final String citizenName;
  final String callType; // 'audio' ou 'video'

  const RescuerCallScreen({
    super.key,
    required this.incidentId,
    required this.citizenId,
    required this.citizenName,
    this.callType = 'audio',
  });

  @override
  State<RescuerCallScreen> createState() => _RescuerCallScreenState();
}

class _RescuerCallScreenState extends State<RescuerCallScreen> {
  final _callService = RescuerCallService();
  
  bool _isConnecting = true;
  bool _isConnected = false;
  bool _isMuted = false;
  bool _isVideoOn = false;
  bool _isSpeakerOn = false;
  int? _remoteUid;
  String _statusText = 'Connexion...';
  Duration _callDuration = Duration.zero;

  @override
  void initState() {
    super.initState();
    _startCall();
  }

  Future<void> _startCall() async {
    try {
      await _callService.initiateCall(
        incidentId: widget.incidentId,
        citizenId: widget.citizenId,
        callType: widget.callType,
      );
      setState(() {
        _isConnecting = false;
        _isVideoOn = widget.callType == 'video';
        _statusText = 'Sonnerie en cours...';
      });
    } catch (e) {
      setState(() {
        _isConnecting = false;
        _statusText = 'Erreur: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A1628),
      body: SafeArea(
        child: Column(
          children: [
            const SizedBox(height: 40),
            
            // Nom du citoyen
            Text(
              widget.citizenName,
              style: const TextStyle(
                color: Colors.white, fontSize: 24, fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              _statusText,
              style: TextStyle(
                color: Colors.white.withOpacity(0.7), fontSize: 14,
              ),
            ),
            
            const Spacer(),

            // Zone vidéo (si appel vidéo)
            if (_isVideoOn && _remoteUid != null)
              Expanded(
                flex: 3,
                child: AgoraVideoView(
                  controller: VideoViewController.remote(
                    rtcEngine: _callService._engine!,
                    canvas: VideoCanvas(uid: _remoteUid!),
                    connection: RtcConnection(
                      channelId: _callService.currentChannelName!,
                    ),
                  ),
                ),
              ),

            const Spacer(),

            // Contrôles
            Padding(
              padding: const EdgeInsets.only(bottom: 40),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  _controlButton(
                    icon: _isMuted ? Icons.mic_off : Icons.mic,
                    label: _isMuted ? 'Unmute' : 'Mute',
                    color: _isMuted ? Colors.red : Colors.white24,
                    onTap: () async {
                      setState(() => _isMuted = !_isMuted);
                      await _callService.toggleMute(_isMuted);
                    },
                  ),
                  _controlButton(
                    icon: Icons.call_end,
                    label: 'Raccrocher',
                    color: Colors.red,
                    size: 64,
                    onTap: () async {
                      await _callService.endCall();
                      if (mounted) Navigator.of(context).pop();
                    },
                  ),
                  _controlButton(
                    icon: _isSpeakerOn ? Icons.volume_up : Icons.volume_down,
                    label: 'HP',
                    color: _isSpeakerOn ? Colors.blue : Colors.white24,
                    onTap: () async {
                      setState(() => _isSpeakerOn = !_isSpeakerOn);
                      await _callService.toggleSpeaker(_isSpeakerOn);
                    },
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _controlButton({
    required IconData icon,
    required String label,
    required Color color,
    required VoidCallback onTap,
    double size = 56,
  }) {
    return Column(
      children: [
        GestureDetector(
          onTap: onTap,
          child: Container(
            width: size, height: size,
            decoration: BoxDecoration(shape: BoxShape.circle, color: color),
            child: Icon(icon, color: Colors.white, size: size * 0.45),
          ),
        ),
        const SizedBox(height: 8),
        Text(label, style: const TextStyle(color: Colors.white70, fontSize: 12)),
      ],
    );
  }

  @override
  void dispose() {
    _callService.endCall();
    super.dispose();
  }
}
```

---

## 2. Côté Citoyen (Receveur)

### 2.1. Écoute des appels entrants via Realtime

Le citoyen écoute la table `call_history` pour détecter les appels entrants des urgentistes.

```dart
// lib/services/incoming_rescuer_call_listener.dart

import 'package:supabase_flutter/supabase_flutter.dart';

class IncomingRescuerCallListener {
  final _supabase = Supabase.instance.client;
  RealtimeChannel? _channel;

  /// Commencer à écouter les appels entrants pour ce citoyen
  /// [citizenId] - l'ID du citoyen dans users_directory
  /// [onIncomingCall] - callback avec les données de l'appel
  void startListening({
    required String citizenId,
    required Function(Map<String, dynamic> callData) onIncomingCall,
  }) {
    _channel = _supabase.channel('rescuer-calls-$citizenId');

    _channel!.onPostgresChanges(
      event: PostgresChangeEvent.insert,
      schema: 'public',
      table: 'call_history',
      filter: PostgresChangeFilter(
        type: PostgresChangeFilterType.eq,
        column: 'citizen_id',
        value: citizenId,
      ),
      callback: (payload) {
        final record = payload.newRecord;
        
        // Ne réagir qu'aux appels "ringing" des urgentistes
        if (record['status'] == 'ringing' && 
            record['role'] != null &&
            record['channel_name']?.toString().startsWith('RESCUER-') == true) {
          onIncomingCall(record);
        }
      },
    );

    _channel!.subscribe();
  }

  void stopListening() {
    _channel?.unsubscribe();
    _channel = null;
  }
}
```

### 2.2. Répondre à un appel

```dart
// lib/services/citizen_answer_call_service.dart

import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:agora_rtc_engine/agora_rtc_engine.dart';

class CitizenAnswerCallService {
  final _supabase = Supabase.instance.client;
  RtcEngine? _engine;
  
  String? currentCallId;
  String? currentChannelName;

  /// Répondre à un appel entrant d'un urgentiste
  Future<void> answerCall({
    required String callId,
    required String channelName,
    required bool isVideo,
  }) async {
    currentCallId = callId;
    currentChannelName = channelName;

    // 1. Récupérer un token Agora pour ce canal
    final tokenResponse = await _supabase.functions.invoke(
      'agora-token',
      body: {
        'channelName': channelName,
        'uid': 0,
        'role': 'publisher',
        'expireTime': 3600,
      },
    );

    if (tokenResponse.status != 200) {
      throw Exception('Impossible de récupérer le token Agora');
    }

    final token = tokenResponse.data['token'];
    final appId = tokenResponse.data['appId'];

    // 2. Mettre à jour le statut dans call_history
    await _supabase
        .from('call_history')
        .update({
          'status': 'active',
          'answered_at': DateTime.now().toUtc().toIso8601String(),
        })
        .eq('id', callId);

    // 3. Initialiser et rejoindre Agora
    _engine = createAgoraRtcEngine();
    await _engine!.initialize(RtcEngineContext(appId: appId));

    _engine!.registerEventHandler(RtcEngineEventHandler(
      onUserOffline: (connection, remoteUid, reason) {
        // L'urgentiste a raccroché
        endCall();
      },
    ));

    await _engine!.enableAudio();
    if (isVideo) {
      await _engine!.enableVideo();
      await _engine!.startPreview();
    }

    await _engine!.joinChannel(
      token: token,
      channelId: channelName,
      uid: 0,
      options: const ChannelMediaOptions(
        autoSubscribeAudio: true,
        autoSubscribeVideo: true,
        publishMicrophoneTrack: true,
        publishCameraTrack: true,
        clientRoleType: ClientRoleType.clientRoleBroadcaster,
      ),
    );
  }

  /// Rejeter l'appel
  Future<void> rejectCall(String callId) async {
    await _supabase
        .from('call_history')
        .update({
          'status': 'missed',
          'ended_at': DateTime.now().toUtc().toIso8601String(),
          'ended_by': 'citizen_rejected',
        })
        .eq('id', callId);
  }

  /// Raccrocher
  Future<void> endCall() async {
    await _engine?.leaveChannel();
    await _engine?.release();
    _engine = null;

    if (currentCallId != null) {
      await _supabase
          .from('call_history')
          .update({
            'status': 'completed',
            'ended_at': DateTime.now().toUtc().toIso8601String(),
            'ended_by': 'citizen',
          })
          .eq('id', currentCallId!);
    }

    currentCallId = null;
    currentChannelName = null;
  }
}
```

---

## 3. Configuration requise

### 3.1. Dépendances Flutter (pubspec.yaml)

```yaml
dependencies:
  supabase_flutter: ^2.0.0
  agora_rtc_engine: ^6.3.0
  permission_handler: ^11.0.0
```

### 3.2. Permissions

**Android** (`android/app/src/main/AndroidManifest.xml`) :
```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
<uses-permission android:name="android.permission.BLUETOOTH" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
```

**iOS** (`ios/Runner/Info.plist`) :
```xml
<key>NSMicrophoneUsageDescription</key>
<string>Pour les appels audio avec les urgentistes</string>
<key>NSCameraUsageDescription</key>
<string>Pour les appels vidéo avec les urgentistes</string>
```

### 3.3. Demander les permissions au runtime

```dart
import 'package:permission_handler/permission_handler.dart';

Future<bool> requestCallPermissions({bool video = false}) async {
  final permissions = [Permission.microphone];
  if (video) permissions.add(Permission.camera);
  
  final statuses = await permissions.request();
  return statuses.values.every((s) => s.isGranted);
}
```

---

## 4. Constantes et configuration Agora

| Paramètre | Valeur |
|-----------|--------|
| App ID | `e2e0e5a6ef0d4ce3b2ab9efad48d62cf` |
| Codec | VP8 |
| Mode | RTC (communication) |
| Expiration token | 3600 secondes |
| Format canal urgentiste | `RESCUER-{incident_id_8chars}-{timestamp}` |
| Format canal SOS citoyen | `SOS-{incident_id}-{timestamp}` |

---

## 5. Matrice de signalisation (table `call_history`)

| Champ | Urgentiste → Citoyen |
|-------|---------------------|
| `channel_name` | `RESCUER-XXXX-ts` |
| `call_type` | `audio` ou `video` |
| `status` | `ringing` → `active` → `completed` |
| `citizen_id` | ID du citoyen ciblé |
| `operator_id` | ID du profil urgentiste |
| `role` | `secouriste` |
| `caller_name` | Nom de l'urgentiste |
| `incident_id` | ID de l'incident lié |

### Transitions de statut

```
ringing ──▶ active ──▶ completed     (appel normal)
ringing ──▶ missed                    (pas de réponse / rejet)
ringing ──▶ failed                    (erreur technique)
```

---

## 6. Séquence Realtime (REPLICA IDENTITY FULL)

La table `call_history` est configurée avec `REPLICA IDENTITY FULL`, ce qui permet le filtrage serveur sur `citizen_id` (colonne non-primaire). L'app citoyen n'a donc **pas besoin** de filtrer côté client — Supabase ne transmet que les lignes correspondantes.

### Filtres Realtime

| Côté | Filtre | Événement |
|------|--------|-----------|
| Citoyen | `citizen_id = {mon_id}` | `INSERT` (détection d'appel entrant) |
| Urgentiste | `id = {call_id}` | `UPDATE` (suivi statut: répondu, rejeté, terminé) |

---

## 7. Gestion des erreurs et cas limites

| Scénario | Comportement |
|----------|-------------|
| Citoyen hors ligne | L'appel reste en `ringing` 60s puis passe à `missed` (cleanup serveur) |
| Perte réseau urgentiste | Reconnexion auto Agora (3 tentatives, backoff exponentiel) |
| Perte réseau citoyen | `onUserOffline` déclenché chez l'urgentiste → statut `completed` |
| Double appel | Le canal unique (`RESCUER-{id}-{ts}`) empêche les collisions |
| Citoyen bloqué | L'Edge Function vérifie via `is_citizen_blocked()` avant d'initier |

---

## 8. Checklist d'intégration

- [ ] Installer `agora_rtc_engine` et `permission_handler`
- [ ] Ajouter les permissions Android/iOS
- [ ] Implémenter `RescuerCallService` dans l'app urgentiste
- [ ] Implémenter `IncomingRescuerCallListener` dans l'app citoyen
- [ ] Implémenter `CitizenAnswerCallService` dans l'app citoyen
- [ ] Créer l'UI d'appel entrant (overlay fullscreen avec Accept/Reject)
- [ ] Créer l'UI d'appel en cours (contrôles mute/speaker/hangup/video)
- [ ] Tester la signalisation Realtime entre les deux apps
- [ ] Tester les appels audio et vidéo sur réseau réel
- [ ] Vérifier la libération des ressources Agora à chaque fin d'appel
