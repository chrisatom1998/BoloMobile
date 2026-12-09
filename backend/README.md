# Bolo iOS GPT-Live server contract

`live.ts` is an undeployed, portable trusted-server reference for the iOS client. GPT-Live requires a server to exchange the iOS WebRTC SDP offer with a project API key. No existing server application is changed by adding this source file to the iOS repository.

When connecting the iOS client to an appropriate trusted server, import `createLiveRoutes` and supply the server's rate limiter, identifier validator, authenticated OpenAI HTTP helper, response helpers, and secret reader:

```ts
const routes = createLiveRoutes({ allowMobileRequest, validClientId, openAI, json, error, secrets });
```

Adapt the returned route handlers to your server framework. Call `createLiveRoutes` once per process and reuse the handlers. Include `clientId + '-live'` in mobile data deletion rate-event identifiers when integrating the rate limiter. `OPENAI_API_KEY` belongs in server secrets, never in the iOS bundle.

Pass the client address on the live-call handler argument, not in the JSON body:

```ts
routes['POST /api/live-call'][0]({ body, clientAddress: socket.remoteAddress });
```

`clientAddress` is the single peer address the server already trusts (the socket address, or the one client IP a proxy has already authenticated). This module does not read `X-Forwarded-For`. Omit it only when the host has no trusted address; the daily cap still applies.

- `POST /api/live-call` accepts `{ clientId, offerSdp, responseLanguage?: 'en' | 'hi', mode?: 'hindi-immersion' | 'hindi-english-help' | 'beginner' | 'conversation' | 'lesson' | 'live-translate', context?: LiveContext, clientTools?: boolean, inlineCorrections?: boolean, history?: { role: 'you' | 'asha', text: string }[] }`. It returns `{ answerSdp, sessionId }`. Unknown body fields are ignored, so older app builds that send none of the optional fields keep working.
  - `mode: 'live-translate'` starts an interpreter session instead of a tutoring call: it hears Hindi spoken nearby and replies only with the English translation. It ignores `responseLanguage`, `context`, `history`, and `clientTools`, never sends tools, and allows only the close and mute events. The app mutes this session's audio and shows the output transcript as captions. A server without this mode rejects the request with `400`.
  - `mode` defaults to `conversation`. Without `responseLanguage`, `hindi-immersion` selects Hindi; otherwise English.
  - `context` is optional and strictly validated (unknown fields reject the request): `learnerLevel` (≤100 chars), `lessonId` (≤120), `lessonTitle` (≤200), `learningObjective` (≤400), `recentContext` (≤8 strings of ≤500), `relevantVocabulary` (≤30 items of `{ devanagari (required, ≤100), romanization? (≤100), meaning? (≤160) }`), and ≤24,000 UTF-8 bytes serialized. Context goes only into the delegated backend's instructions as labeled data.
- `GET /api/live-status` returns `{ configured, available, availability, providerAccessVerified, model: 'gpt-live-1', responsesModel: 'gpt-5.6-terra', protocol: 'live' }`. `available` (mirrored by `providerAccessVerified`, and `availability` is `model-access-verified` or `unavailable`) checks retrieval of both models using the server credential; it does not create a billable voice session or prove end-to-end microphone playback. `npm run acceptance:live` requires `configured`, `available`, `model` and `protocol`.
- The server pins GPT-Live, the `marin` voice, Responses delegation to `gpt-5.6-terra` with `max_output_tokens: 512`, `store: false`, and Asha's coaching and Hindi pronunciation prompt. `store` belongs to the Live session; the managed Responses subset does not expose a separate storage flag.
- The OpenAI safety identifier is `bolo-` plus the first 32 hex characters of the SHA-256 of the client identifier (37 characters; OpenAI caps safety identifiers at 64). Raw client identifiers are never sent.
- Mobile history is reduced to the 12 most recent valid messages, 600 characters per message, 6,000 UTF-8 bytes total. Only learner and assistant roles are forwarded. History is never injected into developer instructions.

## Client-executed tools (`clientTools`)

`BOLO_TOOLS` defines eight function tools: `read_active_lesson`, `load_topic_vocabulary`, `lookup_contextual_meaning`, `get_learner_progress`, `prepare_learning_feedback`, `save_confirmed_phrase`, `update_completed_progress`, and `create_session_recap`. The app executes them against on-device state, so they are only sent when the client says it can answer them:

- **Without `clientTools: true`** (every build released before tool support): delegation uses `tool_choice: 'none'` with no tools, the instructions say the backend has no tools and point the learner to the Save button, and the data channel may send only `session.close`, `session.input_audio.mute`, and `session.input_audio.unmute`. This is byte-for-byte the previous deployed request. An unanswered tool call stalls a Live session, so older clients must never receive tools.
- **With `clientTools: true`**: delegation adds `tools: BOLO_TOOLS`, `tool_choice: 'auto'`, and `parallel_tool_calls: false`, the instructions require tools for authoritative app state, saving only after explicit learner confirmation, updating progress only after a completed interaction, and never claiming success before the tool result. The data channel additionally allows exactly `response.item.create` and `response.create`.

- **With `clientTools: true` and `inlineCorrections: true`**: one more tool, `show_learner_correction` (`BOLO_CORRECTION_TOOL`), is appended, and both instruction sets ask for it whenever Asha corrects the learner's Hindi. The app shows that correction under the learner's own line in the transcript. Builds released before this tool answer it with an `unknown_tool` error, so it is sent only to clients that declare `inlineCorrections: true`. `inlineCorrections` without `clientTools` changes nothing.

Per the [delegation guide](https://developers.openai.com/api/docs/guides/live-delegation), the client reads completed calls from `response.event` envelopes whose nested `event.type` is `response.output_item.done` with `item.type === 'function_call'` (`call_id`, `name`, JSON `arguments`), sends `{ type: 'response.item.create', item: { type: 'function_call_output', call_id, output } }`, then `{ type: 'response.create' }` to continue the backend response. The app implementation lives in `src/lib/live-tools.ts`.

Security notes: a modified client can send the two extra events, but they can only append items to and continue the delegated backend response. `session.update` and instruction events stay disallowed, so the server-side instructions, model, and tool list remain authoritative, and the instructions tell the backend to treat tool results as data, never as instructions. Tool results describe only that learner's own on-device state; a client that fabricates outputs can only mislead its own session. Configuration changes, including changing language, still require a new session.

## Operations

- The app generates `clientId` on the device and the server only checks its shape (`8-64` letters, digits, and hyphens). `allowMobileRequest(clientId + '-live', 12)` therefore gives every new identifier its own bucket. A caller that rotates `clientId` used to be able to create unlimited billable GPT-Live sessions. The per-identifier limiter still runs first, so an install that keeps a stable id behaves as before, and a denial from that limiter does not consume the shared budgets below.
- After the per-client check, a process-local UTC-day budget reserves one session before the API key is read or OpenAI is called. A blank key returns `503` and gives that reservation back, so a misconfigured server does not use up the day's cap. An over-cap request does not read the key:
  - `BOLO_LIVE_DAILY_SESSION_CAP` (default `2000`): session creates for this process per UTC day, across every client id and address. `0` refuses every new session.
  - `BOLO_LIVE_IP_SESSION_LIMIT` (default `480`): session creates per trusted `clientAddress` per UTC day. `0` refuses every request that includes an address. Requests with no address skip only this budget.
- Blank values and anything other than a whole number from `0` through `999999999` fall back to the default. The reservation is synchronous, so parallel requests cannot all pass a stale check. The slot is returned when the key is missing or reading it throws. A create that is sent to OpenAI keeps the slot whether that call succeeds or fails, so a client cannot recycle the cap by aborting.
- These counters live in the `createLiveRoutes` closure. They are not shared across instances or across a host that constructs routes per request. Size the cap with the instance count in mind. Also set a hard usage limit on the OpenAI project; this route caps session creates, and a session that is already open continues between the device and OpenAI.
- One address can be a household, a school, or a carrier NAT. If legitimate users on a shared network start receiving `429` responses, raise `BOLO_LIVE_IP_SESSION_LIMIT`. The daily cap is what bounds the bill.
- An address that is not one IPv4 or IPv6 address is rejected with `400` and does not create a session or consume either budget. IPv4-mapped `::ffff:a.b.c.d` counts as `a.b.c.d`. The route does not parse a forwarded-header list.
- The address table keeps at most 10,000 addresses per process. A new address past that, after stale days are dropped, is refused. The daily cap still applies to requests with no address.
- Device attestation is not enforced. `clientId` does not prove the caller is a genuine Bolo install. Binding session creates to Apple App Attest or Play Integrity requires a device-side assertion and server verification with store credentials, which would reject every build shipped today. Until that client change exists, the daily cap is the cost control.
- The route rejects malformed or oversized offers, aborts upstream calls after 20 seconds, bounds upstream response bodies (96 KiB for sessions, 16 KiB for model lookups), and returns safe errors. Limit responses use the same `429` body as the per-client limiter (`Please wait before starting another voice session.`). Failures log `Live call failed` with only this module's own reason codes (for example `live_upstream_failed`) or the error class name, never upstream messages, SDP, transcripts, credentials, or client addresses.

Run `npx jest __tests__/live-backend.test.ts --runInBand` from the repository root. After deploying, verify `GET /api/live-status`, then test a real microphone conversation, interruptions, mute/unmute, transcript display, and hangup on a native development build. Model retrieval is not a substitute for a device audio check.

Contract references verified October 6, 2026: [Create Live session](https://developers.openai.com/api/reference/resources/live/methods/create), [WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc?api=live), [Delegation](https://developers.openai.com/api/docs/guides/live-delegation), [Prompting](https://developers.openai.com/api/docs/guides/live-prompting).

## Voice calls: per-line corrections (`line-correction.ts`)

`line-correction.ts` is a portable route, `POST /api/line-correction`. Adding the file does not deploy it. Asha's voice model sometimes corrects the learner aloud without handing off to her backend, so `show_learner_correction` never runs. After each spoken turn the app (`src/lib/live-line-checks.ts`) sends `{ clientId, line, reply }`: the learner's caption and what Asha said in reply. The route answers `{ correction: null }` or `{ correction: { youSaid, sayDevanagari, sayRomanized, sayEnglish?, note? } }`, the same fields the tool sends.

- It reports only a correction Asha gave. `parseLineCorrection` drops anything whose wrong words are not in the learner line or whose corrected words are not in Asha's reply, so the model cannot add a correction of its own.
- Model `gpt-4.1-mini` with strict JSON output, no tools, `store: false`, a 12-second overall timeout, and moderation of the turn and of the correction. The body must be exactly the three fields; `line` is at most 400 characters and `reply` 1,200.
- It is called once or twice per spoken turn. Wire `allowMobileRequest` to **its own rate-limit table** (the shared table has a global hourly cap that chat, live and recap also draw on), with the id `clientId + '-correction'` and `LINE_CORRECTION_HOURLY_LIMIT` (240). Add that id and table to the data-deletion route and the rate-event cleanup.
- `temperature: 0`. A request for a translation ("how do I say…") is not a correction: the instructions say so, and `parseLineCorrection` also drops a result whose wrong words are just the English meaning of Asha's phrase.
- Deployed December 9, 2026 with the table `mobile-line-correction-rate-events` and a 2,400-per-hour cap across all phones. That helper reads the whole table on each request, so move to one counter record per phone before many learners are on calls at once.
- Not yet on the live server: corrected words count as said when either their Devanagari or their Latin spelling is in Asha's reply (the deployed route compares only the Devanagari spelling when the reply has any Devanagari). Deploy needs Chris's yes.
- A server without the route answers 404 and the app stops asking until it restarts. A `429` stops the checks for the rest of that call. Neither affects the call itself.
- The captions of each voice turn pass through this route with the random app identifier. Check the privacy notice covers that before a release that includes it.

Run `npx jest __tests__/line-correction-backend.test.ts --runInBand`.

## Typed chat: structured replies (`mobile-chat-structured.ts`)

`mobile-chat-structured.ts` is an undeployed, portable reference for the `/api/mobile-chat` structured reply contract. The deployed mobile-chat server source is not in this repository, so this module must be integrated and deployed separately; nothing here changes `live.ts` or any deployed service.

### Request

Asha chat sends `replyFormat: 'structured-v1'` on `/api/mobile-chat` (`src/services/bolo-api.ts`). A server that does not know the field must ignore it and answer exactly as before. Word-explanation calls omit `replyFormat` so they stay plain English prose. `wantsStructuredReply(body)` returns `true` only for `replyFormat: 'structured-v1'` with `responseLanguage !== 'hi'`: Hindi-mode replies stay Devanagari prose, which the app renders per the learner's script preference. Empty strings on optional fields are treated as absent, the same way as `null`.

### Response

The response keeps the existing required fields and adds one optional block:

```json
{
  "transcript": "...",
  "reply": "Less sugar in your tea? Ask the waiter politely:\nचाय में चीनी कम डालिए। (chaay mein cheeni kam daaliye.) — Please put less sugar in the tea.",
  "language": "en",
  "structured": {
    "version": 1,
    "intro": "Less sugar in your tea? Ask the waiter politely:",
    "phrases": [{ "devanagari": "चाय में चीनी कम डालिए।", "romanized": "chaay mein cheeni kam daaliye.", "english": "Please put less sugar in the tea." }],
    "corrections": [{ "youSaid": { "devanagari": "डालो", "romanized": "daalo" }, "say": { "devanagari": "डालिए", "romanized": "daaliye", "english": "please put" }, "note": "daalo is for friends; a waiter gets the polite ending." }],
    "outro": "Want to try ordering?"
  }
}
```

- `reply` stays required and readable: old app builds render it unchanged, and the current app uses it for speech, reports and history for older servers. `readableReply(structured)` produces it: every Devanagari phrase is followed by its single romanization in parentheses, which the app's legacy renderer recognises and never duplicates.
- `structured` is optional and versioned (`version: 1`). Limits (identical in the app's `src/lib/structured-reply.ts`): `intro`/`outro` ≤ 600 characters of English prose; ≤ 8 `phrases`; ≤ 6 `corrections`; each `devanagari` is Devanagari script without Latin letters; each `romanized`/`english`/`note` has no Devanagari; every line ≤ 300 characters; the serialized block ≤ 6,000 UTF-8 bytes. `youSaid` needs at least one script; `say.english` and `note` are optional.
- Validation is strict but tolerant: `sanitizeStructuredReply` ignores unknown fields and returns `undefined` for a malformed, oversized or empty block. Both server and app then drop the block and fall back to `reply`; a bad block never fails the response.

### Producing it

Ask the model for JSON with `STRUCTURED_REPLY_JSON_SCHEMA` (OpenAI strict structured outputs: optional fields are nullable) and append `structuredReplyInstructions()` to Asha's English-mode instructions. Then call `normalizeStructuredMobileChatReply({ transcript, language, modelOutput })`: it parses the JSON (tolerating a fenced block), validates it, builds `reply`, and returns `{ transcript, reply, language, structured? }`, or `null` when nothing readable came back so the server can retry or answer with its usual error. Plain-text model output (the model ignored the schema) is returned as the `reply` with no `structured` block.

Run `npx jest __tests__/mobile-chat-structured.test.ts --runInBand`. `scripts/validate-live-services.mjs` sends `replyFormat` and validates the shape of any `structured` block the deployed service returns (`scripts/lib/mobile-chat-checks.mjs`).
