# Analyse complète — Système de transcription temps réel (Opérateur + Appelant)

> **Composant principal** : `src/components/dashboard/TranscriptionPanel.tsx` (861 lignes)
> **Edge function** : `supabase/functions/elevenlabs-scribe-token/index.ts`
> **Fournisseur** : ElevenLabs Scribe v2 Realtime (`scribe_v2_realtime`)
> **SDK client** : `@elevenlabs/react` (hook `useScribe`)
> **Date d'analyse** : 2026-04-17

---

## 1. Vue d'ensemble

L'application transcrit en temps réel les deux côtés d'un appel SOS :

- **Côté APPELANT (citoyen)** — flux audio reçu via Agora RTC (WebRTC)
- **Côté OPÉRATEUR** — micro local du poste de la centrale (optionnel)

Les deux flux utilisent **deux instances indépendantes** du hook `useScribe` connectées à des sessions WebSocket distinctes chez ElevenLabs. Cette séparation est nécessaire car chaque session ne peut transcrire qu'**une seule source audio à la fois**.

```
┌────────────────────────────────────────────────────────────────┐
│                     TranscriptionPanel.tsx                     │
│                                                                │
│   ┌──────────────────────┐     ┌──────────────────────┐       │
│   │   callerScribe       │     │   operatorScribe     │       │
│   │   (TOUJOURS ON)      │     │   (toggle, OFF par   │       │
│   │                      │     │    défaut)           │       │
│   │   Mode : sendAudio   │     │   Mode : microphone  │       │
│   │   manuel (PCM_16000) │     │   natif (auto)       │       │
│   └──────────┬───────────┘     └──────────┬───────────┘       │
│              │                             │                   │
│              ▼                             ▼                   │
│   Agora remoteUser.audioTrack    navigator.mediaDevices       │
│   → MediaStream                  .getUserMedia()              │
│   → AudioContext (48kHz)         (géré par le SDK)            │
│   → ScriptProcessor (4096)                                    │
│   → Resample 48k→16k                                          │
│   → Float32 → Int16 → Base64                                  │
│   → callerScribe.sendAudio()                                  │
└────────────────────────────────────────────────────────────────┘
              │                             │
              ▼                             ▼
   ┌────────────────────────────────────────────────┐
   │  ElevenLabs Scribe v2 Realtime (WebSocket)     │
   │  - VAD (Voice Activity Detection)              │
   │  - Multilingue (fra, eng, swa, lin)            │
   │  - Partial + Committed transcripts             │
   └────────────────────────────────────────────────┘
                          │
                          ▼
        ┌────────────────────────────────┐
        │  Supabase                      │
        │  - call_transcriptions (insert)│
        │  - Realtime broadcast          │
        └────────────────────────────────┘
```

---

## 2. Flux APPELANT (citoyen) — pipeline manuel complexe

### 2.1 Pourquoi un pipeline manuel ?

L'audio du citoyen n'arrive **pas par le micro** mais par WebRTC via Agora. Le SDK ElevenLabs ne sait pas capter cette source, donc on doit :

1. Extraire le `MediaStreamTrack` distant depuis Agora
2. Le router dans Web Audio API
3. Convertir manuellement en PCM 16 kHz / Int16 / Base64
4. Envoyer chunk par chunk via `callerScribe.sendAudio(base64)`

### 2.2 Connexion ElevenLabs (`handleStart`, lignes 521-535)

```ts
await callerScribe.connect({
  token,
  audioFormat: AudioFormat.PCM_16000,   // Format imposé
  sampleRate: 16000,                     // Fréquence imposée
});
callerConnectedRef.current = true;
```

> ⚠️ **Critique** : sans `audioFormat` + `sampleRate`, le SDK lève l'erreur
> `Either microphone options or (audioFormat + sampleRate) must be provided`.
> C'est ce qui distingue le mode manuel du mode micro natif.

### 2.3 Capture audio Agora (`startRemoteAudioCapture`, lignes 347-431)

```ts
const remoteUser = remoteUsers.find(u => u.audioTrack);
const mediaStreamTrack = remoteUser.audioTrack.getMediaStreamTrack();
const mediaStream = new MediaStream([mediaStreamTrack]);

// AudioContext laissé au sample rate NATIF (souvent 48 kHz)
// Forcer 16000 ne fonctionne pas sur tous les navigateurs.
const audioContext = new AudioContext();
const nativeSampleRate = audioContext.sampleRate;
const ratio = nativeSampleRate / 16000;

const source = audioContext.createMediaStreamSource(mediaStream);
const processor = audioContext.createScriptProcessor(4096, 1, 1);
source.connect(processor);

// Hack iOS Safari : connexion à un GainNode MUET pour activer le processor
// sans renvoyer le son dans le haut-parleur de l'opérateur (évite l'écho).
const muteGain = audioContext.createGain();
muteGain.gain.value = 0;
processor.connect(muteGain);
muteGain.connect(audioContext.destination);
```

### 2.4 Traitement par bloc (`onaudioprocess`, lignes 384-423)

À chaque bloc de 4096 samples (~85 ms à 48 kHz) :

1. **Détection de signal** très permissive (seuil `0.001` car GSM = signal faible)
   ```ts
   for (let i = 0; i < pcmData.length; i += 50) {
     if (Math.abs(pcmData[i]) > 0.001) { hasSound = true; break; }
   }
   if (!hasSound) return;  // skip silence
   ```

2. **Rééchantillonnage linéaire** 48 kHz → 16 kHz (interpolation simple)
   ```ts
   const outLength = Math.floor(pcmData.length / ratio);
   const resampled = new Float32Array(outLength);
   for (let i = 0; i < outLength; i++) {
     const srcIdx = i * ratio;
     const idx0 = Math.floor(srcIdx);
     const idx1 = Math.min(idx0 + 1, pcmData.length - 1);
     const frac = srcIdx - idx0;
     resampled[i] = pcmData[idx0] * (1 - frac) + pcmData[idx1] * frac;
   }
   ```

3. **Conversion Float32 → Int16 PCM → Base64** (`float32ToBase64PCM16`, lignes 85-97)

4. **Envoi WebSocket** via `callerScribe.sendAudio(base64)`

5. **Diagnostic** : un log toutes les ~6s avec niveau audio max
   ```
   [Transcription] Audio appelant envoyé: 1365 samples, max=0.234
   ```

### 2.5 Auto-restart sur changement de piste (lignes 449-458)

Si Agora republie un track (reconnexion, switch device, etc.), le `useEffect` détecte le changement de `remoteUsers` et redémarre la pipeline avec un délai de 200 ms.

```ts
useEffect(() => {
  if (!isConnected || !callerConnectedRef.current) return;
  const remoteWithAudio = remoteUsers.find(u => u.audioTrack);
  if (!remoteWithAudio) return;
  stopRemoteAudioCapture();
  const timer = setTimeout(() => startRemoteAudioCapture(), 200);
  return () => clearTimeout(timer);
}, [remoteUsers, isConnected, ...]);
```

---

## 3. Flux OPÉRATEUR (micro local) — mode natif simple

### 3.1 Connexion (`connectOperatorScribe`, lignes 468-484)

```ts
await operatorScribe.connect({
  token,
  microphone: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
});
```

Le SDK gère **automatiquement** :
- `getUserMedia()` (demande de permission micro)
- Encodage PCM
- Streaming WebSocket
- Détection de silence (VAD)

Pas besoin de pipeline Web Audio manuelle. C'est pourquoi cette partie a toujours fonctionné même quand l'appelant ne marchait pas.

### 3.2 Toggle dynamique (lignes 493-500)

```ts
useEffect(() => {
  if (!isConnected) return;
  if (transcribeOperator) connectOperatorScribe();
  else disconnectOperatorScribe();
}, [transcribeOperator, isConnected, ...]);
```

L'opérateur peut activer/désactiver sa propre transcription en cours d'appel sans interrompre celle de l'appelant.

---

## 4. Configuration partagée des deux scribes

```ts
useScribe({
  modelId: "scribe_v2_realtime",
  commitStrategy: CommitStrategy.VAD,        // segmentation auto par silence
  languageCode: actualScribeCode,            // fra | eng | swa
  onPartialTranscript: (data) => { ... },    // texte interim (gris italique)
  onCommittedTranscript: (data) => { ... },  // texte final (sauvegardé en DB)
});
```

### Langues supportées (lignes 57-63)

| Code UI | Label | Code Scribe envoyé |
|---------|-------|--------------------|
| `auto` | Détection auto | `fra` |
| `fra` | Français | `fra` |
| `lingala` | Lingala | `fra` *(fallback : Scribe ne supporte pas Lingala nativement)* |
| `swa` | Swahili | `swa` |
| `eng` | English | `eng` |

> ⚠️ Le code « lingala » est mappé vers le modèle français. ElevenLabs Scribe ne reconnaît pas officiellement le lingala — la transcription tente une approximation phonétique en français.

---

## 5. Persistance et synchronisation multi-opérateur

### 5.1 Sauvegarde DB (`saveToDb`, lignes 220-239)

Chaque transcript **final** (committed) est inséré dans `call_transcriptions` :

```ts
await supabase.from("call_transcriptions").insert({
  call_id: callId,
  incident_id: incidentId,
  speaker: "caller" | "operator" | "unknown",
  content: text,
  language: lang,
  is_final: true,
  operator_id,
  operator_name,
  timestamp_ms: Date.now(),
});
```

### 5.2 Realtime cross-opérateur (lignes 179-214)

Si plusieurs opérateurs ouvrent le même appel (transfert, supervision), tous voient les mêmes transcripts en direct grâce à un canal Supabase Realtime :

```ts
supabase.channel(`transcriptions-${callId}-${...}`)
  .on("postgres_changes", {
    event: "INSERT",
    table: "call_transcriptions",
    filter: `call_id=eq.${callId}`,
  }, (payload) => {
    if (row.operator_id === operatorId) return;  // ignore ses propres inserts
    setTranscripts(prev => [...prev, mapped]);
  })
  .subscribe();
```

### 5.3 Historique au montage (lignes 149-173)

Quand le panel est rouvert, on recharge tous les transcripts finals existants pour ce `call_id`, triés par `timestamp_ms`.

---

## 6. Résilience et gestion d'erreurs

### 6.1 Auto-reconnect avant expiration token (lignes 567-613)

Les tokens ElevenLabs expirent à **15 min**. À **14 min**, on force une reconnexion automatique :

- Maximum **5 reconnexions** par session (`maxReconnects = 5`)
- Récupère un nouveau token, déconnecte/reconnecte les deux scribes
- Redémarre la pipeline Agora si une piste distante existe

### 6.2 Sanitization (lignes 79-83)

Filtrage des caractères de contrôle pour éviter les artefacts :
```ts
text.replace(/[^\u0000-\u024F...\d]/g, "").trim();
```

### 6.3 Tolérance aux erreurs sendAudio (lignes 417-422)

Si le scribe se déconnecte entre deux blocs audio, l'envoi échoue silencieusement sans casser la pipeline.

---

## 7. Edge Function `elevenlabs-scribe-token`

Rôle : exposer la clé `ELEVENLABS_API_KEY` côté serveur uniquement.

```ts
POST https://api.elevenlabs.io/v1/single-use-token/realtime_scribe
Headers: { "xi-api-key": ELEVENLABS_API_KEY }
→ { token }  // valide 15 min, à usage unique
```

- Pas d'auth utilisateur requise (`verify_jwt = false` côté Supabase)
- Le client appelle cette function 1× au start, puis 1× toutes les 14 min
- Si toggle opérateur activé : 2× au start (1 pour caller + 1 pour operator)

> 💡 **Optimisation possible** : un seul appel pourrait retourner 2 tokens, mais l'API ElevenLabs ne le permet pas — chaque token est à usage unique.

---

## 8. Sources de données par speaker

| Speaker | Source audio | Mode connexion | Format envoyé |
|---------|--------------|----------------|---------------|
| `caller` | Agora `remoteUser.audioTrack` | `audioFormat + sampleRate` (manuel) | PCM 16000 Hz Int16 base64 |
| `operator` | Micro local (`getUserMedia`) | `microphone: {...}` (auto) | géré par SDK |
| `unknown` | — | — | — |

Le speaker est **fixé en dur** dans chaque scribe (pas de diarization) :
- `callerScribe.onCommittedTranscript` → toujours `speaker: "caller"`
- `operatorScribe.onCommittedTranscript` → toujours `speaker: "operator"`

---

## 9. Points faibles identifiés

| # | Problème | Impact | Sévérité |
|---|----------|--------|----------|
| 1 | `ScriptProcessorNode` est **déprécié** (Web Audio API) | Marche encore partout, mais avertissements console | 🟡 Moyen |
| 2 | Rééchantillonnage **linéaire sans filtre anti-aliasing** | Artefacts à haute fréquence, mais inaudible sur téléphonie GSM | 🟢 Faible |
| 3 | Seuil signal `0.001` très permissif | Envoi possible de bruit de fond → tokens consommés inutilement | 🟡 Moyen |
| 4 | Lingala mappé sur modèle français | Transcription approximative phonétique | 🟡 Moyen |
| 5 | Pas de fallback si scribe tombe entre 2 reconnects | Trou dans la transcription jusqu'au prochain reconnect | 🟡 Moyen |
| 6 | 2 appels token edge function au start si toggle ON | Latence supplémentaire ~300ms | 🟢 Faible |
| 7 | Pas de retry exponentiel sur erreur `connect()` initial | Échec définitif au démarrage | 🟠 Important |
| 8 | Pas de monitoring du **niveau audio entrant** côté UI | Difficile de diagnostiquer "pas de son" | 🟡 Moyen |
| 9 | Auto-scroll bloque la lecture historique | UX dégradée si l'opérateur veut relire | 🟠 Important |
| 10 | `entryIdCounter` (useRef) global → conflits potentiels si remontage | Très rare | 🟢 Faible |

---

## 10. Améliorations recommandées (priorisées)

### 🔴 Court terme

1. **Migrer `ScriptProcessorNode` → `AudioWorkletNode`**
   Plus performant (thread audio dédié), pas de warnings. Demande un fichier worklet séparé.

2. **Indicateur visuel niveau audio appelant** (VU-mètre)
   Permettrait de voir instantanément si l'audio Agora arrive vraiment.

3. **Retry exponentiel sur `handleStart`**
   Actuellement 1 seule tentative — ajouter 3 essais avec backoff.

4. **Stop auto-scroll** quand l'utilisateur scroll manuellement vers le haut.

### 🟡 Moyen terme

5. **Détection de silence plus intelligente** (RMS sur 100 ms vs sample brut)
   Évite d'envoyer du souffle GSM continu.

6. **Banner d'erreur dédié** avec bouton "Réessayer" plutôt qu'un simple `setError`.

7. **Compteur tokens consommés** dans le footer (estimation coût ElevenLabs).

### 🟢 Long terme

8. **Diarization sur le flux opérateur** si plusieurs voix dans le poste.

9. **Support natif lingala** : entraîner un modèle custom ou utiliser un fallback Whisper.

10. **Mode "transcription only"** sans audio Agora (pour rejouer un enregistrement).

---

## 11. Cycle de vie complet d'une session

```
1. User clique "Démarrer"
   └─> handleStart()
       ├─> POST /elevenlabs-scribe-token  →  token caller
       ├─> callerScribe.connect({ token, audioFormat, sampleRate })
       ├─> Si remoteUsers a audioTrack : startRemoteAudioCapture() (delay 300ms)
       │   ├─> AudioContext + ScriptProcessor
       │   └─> processor.onaudioprocess  →  resample  →  base64  →  sendAudio
       └─> Si transcribeOperator : connectOperatorScribe()
           ├─> POST /elevenlabs-scribe-token  →  token operator
           └─> operatorScribe.connect({ token, microphone })

2. ElevenLabs envoie events
   ├─> onPartialTranscript  →  setTranscripts (entry isFinal=false, italique)
   └─> onCommittedTranscript  →  setTranscripts (entry isFinal=true)
                              └─> saveToDb (insert call_transcriptions)
                                  └─> trigger realtime → autres opérateurs

3. À T+14min : auto-reconnect
   └─> disconnect tous les scribes + stopRemoteAudioCapture
   └─> nouveau token + reconnect + restart pipeline

4. User clique "Arrêter" OU panel fermé
   └─> handleStop()
       ├─> callerScribe.disconnect()
       ├─> operatorScribe.disconnect()
       └─> stopRemoteAudioCapture()
           ├─> processor.disconnect()
           ├─> source.disconnect()
           └─> audioContext.close()
```

---

## 12. Tableau de bord rapide pour debugging

| Symptôme | Cause probable | Où regarder |
|----------|----------------|-------------|
| Pas de transcription appelant | Pas de `remoteUser.audioTrack` au moment du `handleStart` | Console : `[Agora] Subscribed to audio of uid=...` |
| Pas de transcription opérateur | Toggle OFF ou permission micro refusée | UI toggle + `navigator.permissions.query({ name: 'microphone' })` |
| Erreur "Either microphone options or..." | `audioFormat`/`sampleRate` manquant | Vérifier `callerScribe.connect()` ligne 525-529 |
| Transcription qui s'arrête à 14-15 min | Token expiré, auto-reconnect a échoué | Console `[Transcription] Auto-reconnect échoué` |
| Texte tronqué/illisible | Sample rate mismatch (48k envoyé en 16k) | Log `[Transcription] Pipeline audio appelant: native=Xkz...` |
| Doublons de transcription | Realtime + insert local sur même opérateur | Filtre ligne 192 : `if (row.operator_id === operatorId) return` |
| Audio appelant inaudible côté opérateur | Pipeline Agora cassée (différent de transcription) | Voir `useAgora.ts` — pas ce composant |

---

## 13. Dépendances clés

| Package | Version utilisée | Rôle |
|---------|-----------------|------|
| `@elevenlabs/react` | dernière | Hook `useScribe`, gestion WebSocket |
| `agora-rtc-sdk-ng` | dernière | Réception audio WebRTC |
| `@supabase/supabase-js` | dernière | Persistance + Realtime |
| `lucide-react` | dernière | Icônes UI |

---

## 14. Conclusion

Le système est **fonctionnel et robuste** pour un usage en production avec 2 sources audio simultanées. L'architecture sépare proprement les responsabilités :

- **Pipeline manuel** pour Agora (nécessaire car SDK ne gère pas WebRTC distant)
- **Pipeline natif** pour le micro (simple et fiable)
- **Persistance + sync multi-opérateur** via Supabase
- **Auto-reconnect** pour les longues sessions

Les principaux axes d'amélioration concernent la **qualité du diagnostic** (VU-mètre, retry visible) et la **modernisation technique** (`AudioWorklet`). Aucune refonte majeure nécessaire.
