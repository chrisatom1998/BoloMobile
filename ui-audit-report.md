# Bolo UI audit — status as of 2026-12-03

Checked against `desk/ui-bug-audit-sweep` (rebased onto `main` at `aace127`). This updates the 2026-10-31 report after the 2026-12-02/03 UI audit and fix sweep. Resolved findings are listed once, under Fixed. Remaining physical-device verification stays under Open / Needs Device Check.

## Open / Needs Device Check

All 42 confirmed code and runtime bugs from the 2026-12-02/03 sweep are fixed on `desk/ui-bug-audit-sweep`. No confirmed code defects remain open; the items below require physical-device verification because no Android emulator is installed and the iOS Simulator blocks live voice:

- **Android edge-to-edge keyboard behavior.** Verify keyboard avoidance on a physical Android device for Asha Chat (`live-screen-view.tsx`, `live-composer-dock.tsx`), `TranscriptPhrasePicker`, `WordDefinitionSheet`, and the lesson name step (`scene/[id].tsx`, which uses `behavior="padding"` while the chat/sheet views use `behavior="height"`).
- **Android 3-button and gesture nav-bar clearance.** Confirm bottom controls stay clear of the system navigation bar on Today (`index.tsx`) and the 7 secondary `ScrollView` screens (`chat-history.tsx`, `last-session.tsx`, `review.tsx`, `lesson-plans.tsx`, `settings.tsx`, `diagnostics.tsx`, `privacy.tsx`).
- **Physical iPhone active-call header (375–393pt).** Confirm `LiveScreenHeader` wraps cleanly without clipping `Settings` when `AshaMinimizeButton` is visible during a live call.
- **Physical iPhone `ChatMessageMenu` secondary modal timing.** Confirm tapping **Words**, **Report**, or multi-candidate **Save phrase** cleanly presents the follow-up sheet/alert under standard motion after `ChatMessageMenu` finishes dismissing.
- **VoiceOver / TalkBack spot-checks.** Verify focus and activation of `QueuedReportRow` **Retry** / **Discard** buttons, `LiveScreenHeader` `Voice | Chat` button roles/selected state, and the `Bolo` stack back-button label.
- **Physical iPhone live-voice check (per `AGENTS.md`).** Run two Asha live-voice calls in a row on a real iPhone, unplugged from the Mac with Continuity Camera off.

## Fixed

### 2026-12-02/03 audit and fix sweep (`desk/ui-bug-audit-sweep`)

#### Critical (#1–#4)

1. **Web top `NativeTabs` bar overlap and clipped `Progress` tab label.** Added `layout.webTabBarInset` top padding on Asha (`live-screen-header.tsx`), Phrases (`phrases.tsx`), and Progress (`progress.tsx`), and scoped Web pill-bar styles in `(tabs)/_layout.tsx` so headers stay clickable and all four tab labels fit at 375–390px.
2. **`RouteErrorBoundary` stuck "Back to Today" and non-scrolling fallback.** `app-error-boundary.tsx` now invokes both `router.replace('/')` and `retry()`, wraps `ErrorFallback` in a centered `ScrollView`, and moves logging, `observe('runtime_error')`, and `releaseSplashScreen()` into `useEffect`.
3. **Quick Review header "Done" no-op on direct URL / cold deep link.** `src/app/_layout.tsx` checks `navigation.canGoBack()` before `navigation.goBack()`, falling back to `router.replace('/')`.
4. **Today tab bottom safe-area / tab-bar inset.** `src/app/(tabs)/index.tsx` reads `useSafeAreaInsets()` and reserves bottom clearance for the floating iOS tab bar and Android nav bar on native platforms.

#### High (#5–#15)

5. **`ChatMessageMenu` dropping secondary Modals/Alerts on iOS.** `chat-message-menu.tsx` and `chat-message-row.tsx` keep the Modal mounted while closing, guard against double-taps, and run selected actions only after dismissal settles (`Modal.onDismiss` plus fallback timer).
6. **Chat mode mic denial dead end and missing active-call controls.** `live-composer-dock.tsx` and `live-screen-view.tsx` render dismissible mic permission guidance (with native **Open Settings**) and an active-call status bar with a 44pt **End call** button in Chat mode.
7. **Android keyboard avoidance and 52px dead bottom gap (previously open from 2026-10-31, expanded).** Enabled Android `KeyboardAvoidingView` on Asha Chat (`live-screen-view.tsx`), `TranscriptPhrasePicker`, `WordDefinitionSheet` (plus `automaticallyAdjustKeyboardInsets`, `keyboardShouldPersistTaps="handled"`, and disabled styling on `Prepare words`), and `scene/[id].tsx` name step; removed the permanent 52px Web bottom gap and keyboard-open Android gap (`live-composer-dock.tsx`, `voice-hero.tsx`, `live.tsx`).
8. **Unreadable failed queued report text and flag icon on light surfaces.** `queued-report-row.tsx` and `chat-message-row.tsx` switched light-surface failure color from `colors.dangerSoft` (`#FBEDEA`) to `colors.danger` (`#A93B2B`).
9. **`QueuedReportRow` hiding Retry/Discard from screen readers.** Removed `accessible` from the outer `<View>` in `queued-report-row.tsx` and labeled excerpt/status text directly so **Retry** and **Discard** are focusable.
10. **Personalized "Say your name" phrase breaking offline audio.** `offline-voice-player.ts`, `scene/[id].tsx`, and `review.tsx` map personalized `"मेरा नाम <Name> है।"` / `"Mera naam <Name> hai."` back to the bundled `"मेरा नाम ... है।"` clip (while keeping exact bundled clips intact).
11. **Practice Reminders broken on Web, unguarded `Linking.openSettings()`, and unmount race.** Added `supportsPracticeReminders()` (`Platform.OS !== 'web'`) in `practice-reminder.ts`, hid reminder controls on Web (`settings.tsx`, `lesson-reminder-offer.tsx`, `scene/[id].tsx`), guarded native `Linking.openSettings().catch(...)`, and added `mountedRef`/`savingRef` guards in `LessonReminderOffer`.
12. **Settings "Delete Bolo data" copy contradicting offline behavior and Privacy Policy.** Aligned `settings.tsx` and `privacy.tsx` copy with `performDeletion()` so both accurately explain that local data is cleared and `clientId` rotates offline, with the old app ID shown for support.
13. **Progress 7-day chart going stale across midnight.** `progress.tsx` subscribes to `useCalendarDay()` and passes `dateKey()` to `weeklyPractice`; `app-state.tsx` refreshes `practiceHistory` on day rollover.
14. **Web `accessible={false}` React DOM warnings blocking Onboarding `Continue`.** Guarded `accessible` off on Web (`aria-hidden` / `alt=""`) across `expo-image` and `lucide-react-native` icons in onboarding, tabs, scenes, live, and floating bubble so Expo's error toast no longer fires.
15. **Web unhandled `pageerror` from onboarding autoplay.** `onboarding.tsx` skips unprompted autoplay on initial Web mount while keeping **Hear it again** playable; `offline-voice-player.ts` catches browser autoplay rejections cleanly.

#### Medium (#16–#35)

16. **Swipe-down minimize allowed while disconnected or pre-consent.** `live-screen-header.tsx`, `live-screen-view.tsx`, and `asha-voice-session.tsx` gate minimize controls, gesture, cover, and floating layer on `aiConsent && status !== 'disconnected'` and clear minimized state on disconnect or consent withdrawal.
17. **Spurious call-end / rapid mute-unmute error banners and swallowed Live Translate Pause errors.** `use-realtime-conversation.ts` throws typed `RealtimeCommandCanceledError` ignored by `realtime-voice-button.tsx` and `live-translate.tsx`, while `live-translate.tsx` surfaces real Pause errors.
18. **`LiveTranslateScreen` Big Text overflow, stuck "Translating…", and missing Open Settings.** Wrapped Big Text in an auto-following `ScrollView`, rendered `"Not translated"` when `!connected`, and added a 44pt native **Open Settings** link on mic denial (`live-translate.tsx`).
19. **`LastSessionScreen` "Start voice" pushing duplicate `(tabs)` stack entry.** Switched `last-session.tsx` to `router.dismissTo('/live')`.
20. **Asha Chat live caption auto-scroll and Voice → Chat mount offset.** `live.tsx` keeps tail-following active during calls, skips count tracking while Chat is unmounted, and scrolls to the latest message once `LiveChatList` mounts.
21. **`LiveScreenHeader` horizontal overflow at 375–393pt during active calls.** `live.tsx`, `live-screen-header.tsx`, and `live-styles.ts` tighten pill padding and wrap the topbar below 408pt when `canMinimize` is active.
22. **Typed Asha replies speaking aloud after switching tabs.** `live.tsx` tracks screen focus and `replySpeechRef`, skipping TTS when unfocused and aborting in-flight reply speech on blur, unmount, chat switch, or reset.
23. **Asha Chat composer height mismatch and 36pt `Voice | Chat` pills.** `live-composer.tsx` sets a 52pt single-line minimum (with Web `rows={1}` expanding cleanly on newlines up to `layout.composerLines`); `live-styles.ts` and `live-screen-header.tsx` raise `modeToggleTab` to 44pt with `accessibilityRole="button"` and `selected` state.
24. **Raw `"Not supported"` Web voice error persisting into Chat.** `realtime-peer.web.ts` maps unsupported/restricted browser contexts to a clear message, and `live.tsx` clears voice-sourced errors when switching to Chat.
25. **`(tabs)` leaking into native iOS and Web Back button labels.** `src/app/_layout.tsx` sets `title: 'Bolo'` and `headerBackTitle: 'Bolo'` on the `(tabs)` screen.
26. **Phrases category filter stuck invisibly when categories drop from 2 to 1.** `phrases.tsx` resets `activeFilter` to `'All'` whenever `filterOptions.length < 2`.
27. **Script preference ignored on Phrases (`devanagari`) and Today preview chips (`latin`).** `phrases.tsx` uses `phraseCardLines` to hide Latin in Devanagari-only mode, and `index.tsx` formats `heroScene.words` via `displayHindiTranscript` in Latin mode.
28. **Today topbar `"Namaste"` collision and narrow first-run orphan Settings gear.** `index.tsx` keeps the lone Settings gear on row 1 at `<=380pt` when no streak pill is shown, stacks cleanly when the streak pill is present at 1.15–1.39×, and gives the greeting a scaled minimum width so it wraps instead of colliding.
29. **`PhraseCard` and Phrases cards collapsing stacked text at large font sizes.** `phrase-card.tsx` and `phrases.tsx` reset `flex: 0, flexBasis: 'auto', width: '100%'` (and drop fixed `minHeight`) when flipping to column layout.
30. **Progress "Share progress" failing on Web and alerting on cancel.** `progress.tsx` ignores `AbortError`, falls back to `navigator.clipboard.writeText` with inline `"Progress copied to clipboard."` feedback, and cleans up its timer on unmount.
31. **Settings reminder picker truncating minutes to `:00` and double-tap race.** `settings.tsx` preserves exact saved `hour:minute` options and adds a synchronous `savingReminderRef` plus `mountedRef` guard.
32. **Mid-lesson `scene/[id].tsx` name edit, `hearFirst` Listen, and scroll reset.** Updating a name rewrites personalized `weakPhrases` and `X` closes only the name-edit view; `hearFirst` Listen omits English stage directions; `next()` and `replay()` reset scroll state to the top.
33. **`StatusBarScrim` placement and horizontal overflow in practice/speaker rows.** Moved `<StatusBarScrim />` outside `<ScrollView>` in `onboarding.tsx`, added it to `scene/[id].tsx`, and enabled wrapping (`flexWrap: 'wrap'`, `flexShrink: 1`) in `recall-reveal-practice.tsx` and `scene/[id].tsx`.
34. **Android bottom safe-area insets on 7 secondary `ScrollView` screens.** Added `insets.bottom` padding on Android across `chat-history.tsx`, `last-session.tsx`, `review.tsx`, `lesson-plans.tsx`, `settings.tsx`, `diagnostics.tsx`, and `privacy.tsx`.
35. **`FloatingAshaBubble` Web top tab-bar overlap and clipped iOS End target.** `floating-asha.ts` reserves `layout.webTabBarInset` at the top on Web tabs, and `floating-asha-bubble.tsx` widens `SLOT_PAD` and gives `asha-bubble-end` an unclipped 44×44pt hit frame.

#### Low (#36–#42) and follow-ups

36. **Chat reopen stale banners, Voice mode stickiness, and `continueChat` race.** `live.tsx` clears transient banners and live transcripts on chat switch; `chat-history.tsx` always announces chat switches (including when `alreadyOpen`) and guards `continueChat` with `workingRef`.
37. **Scrollable `ChatMessageMenu`.** `chat-message-menu.tsx` caps sheet height to viewport bounds and scrolls menu items while keeping the title and Cancel pinned.
38. **Clipped trailing `"Correct my Hindi"` chip in `LiveComposerDock`.** `live-composer-dock.tsx` and `live.tsx` include the prepended `Hide suggestions` (`X`) button width in `chipViewportWidth`.
39. **`PronunciationRecorder` speech `AbortController` cleared early.** `pronunciation-recorder.tsx` keeps `requestRef.current` active until `speakText` settles so unmount cancels in-flight feedback speech.
40. **Onboarding Recalibrate Cancel fallback and Step 3 Back button.** `onboarding.tsx` falls back to `router.replace('/')` when `!router.canGoBack()` and adds a quiet **Back** button on Step 3.
41. **Visible offline explanations and platform-aware Motion copy.** `review.tsx` and `scene/[id].tsx` explain why online-only controls are disabled when `!aiConsent`; `settings.tsx` adapts Motion copy to `iPhone`, `Android device`, or `browser or system`.
42. **Phrases 44pt targets, Progress wide-viewport layout, and `pointerEvents` cleanup.** `phrases.tsx` raises `speedButton` and category `chip` to 44pt; `progress.tsx` caps width at `maxContentWidth` (640) and wraps `weekHeading`; `index.tsx` and `floating-asha-bubble.tsx` move `pointerEvents` into styles.
- **Multi-word offline name routing (`src/lib/speech.ts`).** Resolves `canonicalLessonAudioText` before language chunk splitting so multi-word personalized names also play offline from the Phrases tab.
- **Pinned retention test suites (`__tests__/asha-session-log-store.test.ts`, `__tests__/sensitive-storage.test.ts`).** Already pinned on `main` (`e7ffb88`, PR #202) to `2026-11-01T12:00:00.000Z` with real async timers so 30-day retention fixtures do not expire as wall-clock dates advance; kept cleanly during rebase.

#### Verification summary (`desk/ui-bug-audit-sweep`, rebased onto `main` `aace127`)

- `npm run typecheck`: **PASS** (0 errors).
- `npm run lint`: **PASS** (0 errors; 1 pre-existing warning in `src/lib/voice-session.ios.ts` `@typescript-eslint/no-require-imports`).
- `BOLO_LIVE_API_URL=https://live.example.test npx jest --runInBand --testPathIgnorePatterns='\.claude/worktrees'`: **133/133 suites passed, 1632/1632 tests passed, 0 failures**.
- Live Web click-through (375×667, 390×844, 1280×800): **PASS** with **0 console errors** and **0 uncaught `pageerror`s** (including confirmation that `LiveComposer` aligns at 52px on Web and expands cleanly on newlines).
- Config and pins: zero changes to `package.json`, `package-lock.json`, `app.json`, or `src/theme.ts`.

### Previously verified (2026-10-31 and already resolved before the sweep)

- **Home header watermark (previously open).** Already removed from `src/app/(tabs)/index.tsx`.
- **Unused theme tokens (previously open).** `heroRaised` and `heroGlyph` were already removed from `src/theme.ts`.
- **Hardcoded pronunciation cue.** The featured-phrase cue uses that phrase's `latin` (`Say “{studioPhrase.latin}” naturally…` in `live.tsx`). The literal `chee-nee kam` cue is gone.
- **Due-phrase cap of 5.** Home, Phrases, and the app-state badge call `dueSavedPhrases` with `Infinity`. The function's default `limit` of 5 remains, and the review screen still starts a five-phrase practice when nothing is due. The badge and header counts are not capped.
- **Recalibrate keeps settings.** `onboarding.tsx` seeds level, script, goal, response language, daily goal, and microphone status from the saved profile when `mode=recalibrate`, and Cancel leaves the flow.
- **Practice timer reset.** The Asha screen resets `useForegroundTimer` on focus and, on background, saves the elapsed seconds and resets so a later blur cannot count them twice.
- **End live voice control.** The end control uses the danger and night surfaces, and the minimal layout no longer parks it on the orb's corner.
- **Review can scroll, and a double tap does not grade twice.** The review screen is a `ScrollView`. `grade()` ignores a second tap on the same phrase.
- **Scene completion does not double-count.** `next()` returns when the current beat was already advanced.
- **Android status-bar insets.** Today, Phrases, Progress, and onboarding add Android top or bottom insets. Today computes `contentTopPadding` from the safe area on Android.
- **Word-definition retry.** A second word does not stay stuck on the first request's loading flag; the sheet only skips when the in-flight request is for the same word.
- **Recording survives a brief `inactive` app state.** `voice-turn-button.tsx` discards an in-progress recording on `background`, not on iOS `inactive`.
- **Response language follows the profile.** The Asha screen reads `learnerProfile.responseLanguage` on each render.
- **Chat rows are text, not edit fields.** `chat-message-row.tsx` sets `accessibilityRole="text"`.
- **Missing route.** `src/app/+not-found.tsx` exists.
