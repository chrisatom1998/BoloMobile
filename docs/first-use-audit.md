# Bolo first-use audit · December 14, 2026

**Verdict — hold native sign-off.** The mobile web interface feels like a learning app, with a clear lesson sequence, consistent warm colors and useful offline alternatives. The lesson controls and progress feedback still need work. This was a local Expo web run in touch-enabled Chromium, based on 094951f with the tutorial branch. It cannot certify iOS or Android.

## What I tried

- Started from empty browser storage at 390 × 844. Chose a wrong greeting, replayed it, changed level, script and goal, used Back, and went through the tutorial. The optional guide uses short steps like [Speak’s onboarding on Mobbin](https://mobbin.com/flows/77b22c97-2cb0-450b-aa54-d31b96617ec5?tab=screens&utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). It asks for no permissions and reopens in Settings.
- Completed A warm hello. Tried slow playback, Translate, hint, wrong answer, retry, bookmark, typed “namaste” and the missing word. Got 2/3 first try and 67% on Progress. Opened mistake practice and exited. Switched plans, previewed a creator lesson, and opened all 11 plans. Automated taps opened **132 unique introductions** (100 curriculum, 2 creator, 30 real-life) and returned to the list. Each showed a title and Start button. None widened the document beyond the viewport. This checks navigation, not every exercise or text boundary.
- Searched saved phrases with and without matches, changed speed, tapped Listen, reviewed with a hint and returned. Filtered pronunciation, played normal and slow prompts, marked four words, verified 2.5/4 rounded to 63%, and advanced.
- Opened Asha, declined consent after expanding the notice, checked empty History and Last session, and opened Live Translate directly. Checked Progress, Settings, script, language, goal and reduced motion, replayed the guide, canceled plan changes, opened Privacy and Diagnostics. Exported synthetic progress, selected the backup and canceled replacement. Canceled deletion. Tried invalid lesson and page links. The unknown-page button returned to Today.
- **Unverified** — actual speaker output, live service responses, AI corrections, microphone permissions, native recording, WebRTC reconnection, live translation accuracy, populated chat archives, native reminders, sharing, external sites, destructive confirmations, screen readers and native performance. Test on a physical iPhone with a disposable profile, including denied and allowed microphone, two consecutive calls, interruption, backgrounding and recovery. Repeat at largest text size and with VoiceOver. Run device flows before release.

## Findings

Priorities are judgments. P1 should be addressed before release. P2 has a workaround.

| Priority | Evidence and effect | Suggested change |
|---|---|---|
| P1 · Trust | Chat history and Last session say “Nothing is uploaded.” Consent describes sending live data to Bolo and OpenAI. The distinction between local history and connected processing is easy to miss. No leak was observed. See chat-history.tsx:110 and last-session.tsx:128,201. | Say “Saved history stays on this device. During live practice, Bolo and OpenAI process your conversation.” |
| P1 · Measurement | Diagnostics counted 135 lessons started after a sweep of previews and only one completion. scene/[id].tsx:181 counts a route mount. Preview traffic makes abandonment look worse. | Record starts on entering practice and track previews separately. |
| P2 · Feedback | A short lesson showed 1 minute at finish, then 0 on Today and Progress. scene/[id].tsx:659 rounds with a minimum of one. (tabs)/index.tsx:89 and progress.tsx:52 truncate. | Use “Less than 1 min” for 1–59 seconds, and total seconds before rounding the week. |
| P2 · Controls | On devices without recognition, opening the keyboard leaves both Check and a large checkmark for “I said it” visible. lesson/say-it-turn.tsx:166–228. A learner could bypass grading accidentally. | Hide self-confirmation while typing, or explicitly label both actions. |
| P2 · Review | After Hear a hint, Got it still led to 0 of 1 remembered. The explanatory note appears only after reveal. review.tsx:178,198–205. | Explain the scheduling effect before playing the hint. Offer one “Practice again” action after using it. |
| P2 · Expectations | Phrases promises a word-by-word score. The selected practice screen only then explains manual self-scoring on this browser. (tabs)/phrases.tsx:141 and pronunciation practice. | Show “Self-check” at entry when automatic scoring is unavailable. |
| P2 · Navigation | Opening /live-translate directly and pressing Back to Asha left the consent screen visible. live-translate.tsx:297 calls back without an in-app fallback. | When there is no stack history, replace with /live. Retest from a cold deep link. |

**Changed in this branch** — replaced “Hear it again” before web playback with “Listen to Namaste”, added Back on step two, reset scroll position between steps and added a skippable four-part tutorial with replay from Settings.

**Suggested order** — clarify data handling, correct start and time metrics, then simplify grading controls and retest navigation. Keep the offline path, retry feedback and explicit self-score calculation.

## Verification and UI Audit assessment

At 320 × 568 I repeated the updated greeting, Back, tutorial, first lesson handoff and Today. The guide was readable and could be completed by scrolling. The direct Live Translate exit issue reproduced twice. The keyboard and microphone findings apply to the browser fallback.

**Provisional 14/20 · Good for the tested web flows.** This is a reviewer judgment, not a native benchmark. Accessibility 3/4 for labeled controls and clear fallback scoring, with ambiguous checks. Performance 2/4 for successful repeated navigation but no physical-device frame or memory measurements. Appearance 4/4 for consistent light theme and visual hierarchy on the sampled screens. Platform conventions 2/4 for the broken deep-link exit and competing controls. Adaptivity 3/4 for the two tested portrait widths. No tablet or landscape coverage. Seven open findings, two P1 and five P2. No confirmed P0 in the tested paths.

Node 22.23.2, npm run verify passed, including lint, TypeScript, 1,941 tests across 147 suites, store asset checks, Maestro definition checks and production configuration with the repository fixture. The first run had 11 failures from a Node proxy warning on standard error. The full rerun passed with NODE_USE_ENV_PROXY unset. No assertions were removed. Device flows were validated as files only.

For follow-up, use /impeccable clarify for consent and scoring, /impeccable harden for the direct link, /impeccable audit for device verification and /impeccable polish for the final pass.
