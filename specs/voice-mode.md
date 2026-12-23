# Voice (Mimo)

Talking to Mimo, the assistant, from the floating companion on any signed-in page. Since decision D-023 (2026-10-09) voice is not a separate mode: spoken and typed turns go to the **same Claude assistant** (`POST /assistant/:userId/chat`), in the same panel, with the same conversation. The panel itself is described in [Advisor](./advisor.md).

**Status: shipped (D-023, 2026-10-09).** Voice is record → transcribe → the same chat → read aloud; there is no realtime voice model. Transcription needs `GROQ_API_KEY` or `OPENAI_API_KEY` (the chain in step 2); the ElevenLabs voice needs `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICES` (set in production and staging since 2026-10-09 with a single voice, Miguel's clone; unset → the browser voice reads replies). Mimo opens only by tapping its floating button: there is no spoken activation phrase (removed by D-032, 2026-10-10).

## User Capabilities

- **Tap to talk.** In the Mimo panel, users tap the mic button, speak, and either stop talking (Mimo notices the silence: 1.3 s after you stop) or tap the mic again to stop and send. In hands-free (also in cook mode) Mimo is more patient in pauses: 2.5 s of silence closes the turn (PRO-87, `turnSilenceMs` in `lib/mimoHandsFree.ts`). While listening, the bubble shows level bars that follow the voice and the status reads «Te escucho…»; then «Un momento…» (transcribing), «Pensando…», «Hablando… (toca para parar)».
- **Spoken replies.** A spoken turn is sent with `mode: 'voice'`, so Mimo answers briefly, in a form meant to be heard. Spoken turns are always read aloud.
- **Read typed replies aloud.** The toggle «Leer las respuestas en voz alta» (panel header icon, and in the profile) also reads replies to typed messages. Off by default; stored per device (`localStorage mimo.speak`).
- **Stop talking.** «Parar» under the composer, or a new mic tap, cuts Mimo off.
- **«Manos libres».** A toggle in the composer (`data-testid="mimo-handsfree"`, `aria-pressed`, named «Manos libres de Mimo»): Mimo starts listening, and after each reply and each silence it listens again, so users can cook and talk without touching the screen. Outside cook mode it turns itself off after 5 minutes without anybody speaking, with the notice «He apagado el manos libres» (PRO-1034). The status line reads «Manos libres» between turns.
- **Hands-free across the app** (PRO-1034, option B). The mic and the hands-free state live in `MimoProvider`, which doesn't unmount on navigation. With hands-free on, closing the panel (✕, Esc, the backdrop, a link in a reply) or moving around the app does **not** turn it off: the panel folds into a bar (`MimoBar.tsx`, `data-testid="mimo-bar"`), at most 56 px tall, above the tab bar on a phone (bottom right next to Mimo's button from md). It shows what Mimo is doing (icon and word: «Escuchando», «Pensando», «Hablando», «En pausa»; the pill is the hands-free toggle), Mimo's last sentence (one line; a tap shows it whole), the chip of what the last turn changed («Martes, cena: Lentejas · Ver», `lib/mimoChange.ts`, kept until the next turn; no chip, nothing changed), «Parar» and «^» (opens the conversation again). The page behind refreshes when Mimo changes something. Mimo's button wears a ring while hands-free is on (pulsing while it listens, still with «reduce motion») and carries `aria-pressed`. A `role="status"` region announces the state when it changes and Mimo's finished sentence. Every target is at least 44×44, everything works with the keyboard and nothing needs a long press. On a phone the page keeps room for the bar (`--mimo-bar-height`, like PRO-122), «Opinión» hides while hands-free is on, and with the keyboard up the bar hides and the mic pauses until it goes.
  - **Ends** with «Parar» (the bar's or the panel's, or said: «Parar», «Para, Mimo»…, `isStopPhrase`, nothing is sent to Mimo), Esc with the panel folded, the toggle, signing out, a page without Mimo, after 5 minutes of silence outside cook mode, and, when it was started in cook mode, leaving `/cook`.
  - **Phone locked or another app** (`visibilitychange`): mic off and Mimo's voice cut. Back within 10 minutes, the bar reads «Manos libres en pausa · Seguir» (one tap, `data-testid="mimo-resume"`); later, it stays off (`handsFreeOnReturn`).
  - Nothing of it is stored: after a reload it starts off.
- **Hands-free in cook mode** (PRO-55). The «Mimo, manos libres» pill in `/recipes/[id]/cook` opens Mimo listening in hands-free. There a silence never ends it: Mimo just listens again (nothing is sent to transcribe). It ends on tapping the pill or «Manos libres» again, «Parar» (always shown in the panel and the bar while hands-free is on), or leaving `/cook`; closing the panel folds it into the bar (PRO-1034). The mic starts 150 ms after the panel opens; tapping «Parar», turning hands-free off or closing the panel inside that window cancels the start, so the mic never turns on (PRO-79, `lib/pendingListen.ts`). See [Cooking mode](./cooking-mode.md).
- **Choose the voice.** When the API offers several ElevenLabs voices, a «Voz» picker shows in the panel header and «Voz de Mimo» in the profile; picking one plays a short preview («Hola, soy Mimo. Así sueno con esta voz…») and is remembered on the device.
- **Cooking by voice.** In cook mode, «siguiente», «repite», «pon un temporizador de 10 minutos» work typed or spoken; Mimo knows which recipe is open (see [Advisor](./advisor.md) → Page context and [Cooking mode](./cooking-mode.md)).
- **Voice onboarding** (`/onboarding/voz`) runs the same loop with `mode: 'onboarding'` (see [User Memory](./user-memory.md)).

## Profile, chapter 04 «Mimo por voz»

Card «Voz» in Ajustes → Mimo (`/profile/ajustes`, PRO-1202; `data-testid="profile-mimo-voice"`, with a status line saying whether Mimo reads replies aloud). Copy: «Mimo está en el botón flotante de cualquier pantalla. Toca el micro para hablarle, o activa «Manos libres» para conversar sin tocar nada mientras cocinas.»
- Toggle «Leer las respuestas en voz alta» («Activo · también cuando escribes» / «Solo cuando le hablas»).
- «Voz de Mimo» picker, when there are several voices.
- There is no «Escuchar …» switch: the background listener for an activation phrase was removed (D-032). On start the app deletes its old device setting (`localStorage ona.voice.wake` + `word.enabled`) so nothing lingers.
- The old «Modo voz» master toggle and its green floating mic are gone.

## How a spoken turn works

1. **Record** (`useRecorder`): MediaRecorder + an analyser on the mic stream (echo cancellation, noise suppression, auto gain). Voice = RMS above 0.025. The turn ends ~1.3 s after speech stops; nobody speaking within 8 s → nothing is sent; 30 s hard cap. Format: webm/opus, mp4 or ogg, whichever the browser supports.
2. **Transcribe**: `POST /stt` (auth, 60 requests/min, monthly spend cap; multipart `audio` ≤ 10 MB, `audio/*` only) → the transcription chain of `services/stt.ts` (2026-10-25, also for WhatsApp voice notes) → `{ text }`. The first provider configured transcribes; when it fails or hears nothing, the next one tries:
   1. **Groq** (`GROQ_API_KEY`, free plan): Whisper `GROQ_TRANSCRIBE_MODEL` (default `whisper-large-v3-turbo`), language `es`, the Spanish prompt about menus and recipes, `verbose_json`. A transcript whose every segment is silence by Whisper's rule (`no_speech_prob` > 0.6 and `avg_logprob` < −1) counts as nothing heard. Takes flac, mp3, mp4, m4a, ogg, wav and webm up to 25 MB.
   2. **OpenAI** (`OPENAI_API_KEY`): `OPENAI_TRANSCRIBE_MODEL` (`gpt-4o-transcribe`), language `es` and the same prompt.

   Never AiKit (PRO-1122): it has no processor contract with Mimoia, so it gets no audio, even with `AIKIT_API_KEY` set (it still makes recipe photos). Each call is one cost row (feature `mimo_voice_transcription`) with the provider and model that transcribed. Everyone failing → 502; everyone hearing nothing → empty text. Empty text in hands-free → listen again.
3. **Answer**: the text goes to `POST /assistant/:userId/chat` with `mode: 'voice'` and the page path, like any typed turn (same history, skills, budget).
4. **Speak**: `POST /tts { text, voice }` (ElevenLabs). The API strips Markdown/links/emoji, says abbreviations in full (`spokenUnits`: «10 min» → «10 minutos», «1 cda» → «1 cucharada», «10-15 min» → «de 10 a 15 minutos», «180 °C» → «180 grados», «4,99 €», «%», «p. ej.», «aprox.»; the conjunction in «7 u 8» stays), cuts at ~1.200 characters on a sentence end, streams MP3 and records the characters (`chat_tts`, `elevenlabs/<model>`, per 1,000 chars). Since 2026-10-09 production and staging offer a single voice, Miguel's clone («Miguel»), so no picker shows (the picker only appears with several voices). Off or failing → the browser's built-in Spanish voice (`speechSynthesis`).
5. **Hands-free**: once playback ends, back to step 1. A silent turn (nobody spoke) sends nothing and goes straight back to step 1; outside cook mode, after 5 minutes without anybody speaking, hands-free ends instead (PRO-1034).

**Also outside Mimo's panel** (D-1037, 2026-11-30): the microphone of «¿Qué soléis cocinar en casa?» in the sign-up and `/repertorio` («O dímelo en voz alta», [Taste](./taste.md)) records one answer (7 s of silence or 2 min at most: it waits for whoever stops to think) and sends it to the same `POST /stt`; the text is appended to the box, nothing is read aloud and nothing goes to the chat. Without voice (402 of the plan, 503 with no provider) it hides the microphone and says «Ahora mismo no puedo escucharte: escríbelo, que también vale.». The same way, «Dictarlo» in [La mesa de la Yaya](./mesa-yaya.md) (17-dic) adds what the revisora says to her note or to «Arreglar».

Browsers without MediaRecorder fall back to the Web Speech API recogniser (`useVoice`); its transcript becomes the same spoken turn.

## Privacy and permissions

- Audio is recorded only after a tap on the mic (or, in «Manos libres», after Mimo's previous reply) and only for one turn; it goes to the API and on to the transcription provider (Groq; OpenAI when Groq fails or isn't set up), and is not stored.
- Nothing listens in the background: the mic is only open while Mimo's panel shows «Te escucho…».
- Mic permission is asked by the browser on first use.
- Spoken turns are not saved as transcripts. The `voice_transcripts` table holds only sessions from the old voice mode (before 2026-10-09) and is no longer written; the admin "Voz" tab only shows those.

## Constraints

- No spoken activation phrase (D-032): opening Mimo always takes a tap. Hands-free is turned on in the panel (or the cook mode's pill) and then goes on with the panel folded (PRO-1034).
- If the mic is denied or missing, the recording ends without a message and Mimo goes back to idle.
- Once you have spoken, the turn closes after 1.3 s of silence when you tapped the mic, 2.5 s in hands-free (PRO-87); one turn lasts 30 s at most.
- Nobody speaking for 8 s ends one turn (nothing is sent) and, in hands-free, Mimo listens again. Outside cook mode hands-free gives up after 5 minutes of silence («He apagado el manos libres»); in cook mode it keeps listening (`handsFreeAfterSilence` in `lib/mimoHandsFree.ts`) until turned off or the user leaves `/cook`; a mic error (no permission, no device) always stops it. Away from the app more than 10 minutes, it stays off.
- With neither `GROQ_API_KEY` nor `OPENAI_API_KEY`, `POST /stt` answers 503 `STT_DISABLED`; when every configured provider fails it is 502 «No te he entendido. Prueba otra vez.», shown in the panel.
- Known limitation: Groq's free plan allows about 2,000 requests and 8 h of audio a day; over it (429) OpenAI takes over.
- Library ElevenLabs voices need a paid plan (free → 402, so the browser voice is used).
- No voice-minutes quota: spoken turns cost one transcription + one chat turn (+ TTS characters), all under the monthly € cap (`USER_MONTHLY_SPEND_CAP_EUR`) and the chat budget ([Advisor](./advisor.md) → Cost guardrail).
- All prompts and speech are Spanish (`es-ES`).
- **AI disclosure (EU AI Act art. 50):** the panel caption (`AI_DISCLOSURE`, `data-testid="ai-disclosure"`) is visible before and during every spoken turn. In the voice onboarding Mimo also says it out loud: its first words are «Hola, soy Mimo, de Mimoia, un asistente de inteligencia artificial.» (PRO-1169, `VOICE_ONBOARDING_GREETING`).
- **History:** the old full-screen voice mode (until 2026-10-09) left only records: `voice_realtime` rows in the cost ledger and their `openai/gpt-realtime*` prices in `config/pricing.ts`, kept so past costs stay priced. No route, env var or UI of it remains.

## Related specs

- [Advisor](./advisor.md) — the Mimo panel, page context, skills, budget
- [Cooking mode](./cooking-mode.md) — the shell Mimo drives by voice
- [User Memory](./user-memory.md) — voice onboarding
- [WhatsApp](./whatsapp.md) — voice notes use the same transcription service
- [Metrics](./metrics.md) — `mimo_voice_transcription` and `chat_tts` costs
- [Design System](./design-system.md) — `MimoButton` / `MimoPanel`

## Source

- [apps/web/src/components/mimo/MimoProvider.tsx](../apps/web/src/components/mimo/MimoProvider.tsx) — voice loop, hands-free, read-aloud setting
- [apps/web/src/components/mimo/MimoPanel.tsx](../apps/web/src/components/mimo/MimoPanel.tsx) — mic, «Manos libres», voice picker, status line
- [apps/web/src/components/mimo/MimoBar.tsx](../apps/web/src/components/mimo/MimoBar.tsx) — the folded panel while hands-free is on (PRO-1034)
- [apps/web/src/lib/mimoChange.ts](../apps/web/src/lib/mimoChange.ts) — the bar's chip of what Mimo changed
- [apps/web/src/lib/mimoHandsFree.ts](../apps/web/src/lib/mimoHandsFree.ts) — hands-free rules (`handsFreeAfterSilence`, `handsFreeOnReturn`, `isStopPhrase`, `leavesCookMode`) and the silence that closes a turn (`turnSilenceMs`)
- [apps/web/src/lib/pendingListen.ts](../apps/web/src/lib/pendingListen.ts) — the cancellable 150 ms mic start after opening the panel (PRO-79)
- [apps/web/src/hooks/useRecorder.ts](../apps/web/src/hooks/useRecorder.ts) — recording with silence detection
- [apps/web/src/hooks/useVoice.ts](../apps/web/src/hooks/useVoice.ts) — read-aloud (`POST /tts`, browser fallback) and the Web Speech recogniser fallback
- [apps/web/src/app/profile/ajustes/page.tsx](../apps/web/src/app/profile/ajustes/page.tsx) — «Voz» card
- [apps/web/src/app/onboarding/voz/page.tsx](../apps/web/src/app/onboarding/voz/page.tsx) — voice onboarding loop
- [apps/api/src/routes/stt.ts](../apps/api/src/routes/stt.ts), [apps/api/src/services/stt.ts](../apps/api/src/services/stt.ts) — `POST /stt`
- [apps/api/src/routes/tts.ts](../apps/api/src/routes/tts.ts), [apps/api/src/services/tts.ts](../apps/api/src/services/tts.ts) — `GET /tts/voices`, `POST /tts`
- [apps/api/src/config/env.ts](../apps/api/src/config/env.ts) — `GROQ_API_KEY`, `GROQ_TRANSCRIBE_MODEL`, `OPENAI_API_KEY`, `OPENAI_TRANSCRIBE_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICES`, `ELEVENLABS_MODEL`
- Tests: `apps/api/src/tests/sttChain.test.ts` (transcription chain), `spendCap.test.ts` (stt/tts gated), `mimoHandsFreeCook.test.ts`, `mimoHandsFreeApp.test.ts`; e2e `apps/web/e2e/cook-handsfree.spec.ts`, `mimo-handsfree-app.spec.ts`, `voice-toggle.spec.ts` (read-aloud switch; no «Escuchar» switch on `/profile`), `chat-voice.spec.ts`, `mimo-companion.spec.ts`
