# Asha Live Chat Option A (Warm Editorial Studio) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the Asha tab into Option A (Warm Editorial Studio) — unifying it with Bolo's warm cream-and-rust palette, adding a clean `Voice | Chat` top toggle, a calm live Voice studio stage with bottom orb dock, and a full-height light Chat transcript + composer.

**Architecture:** Keep `src/app/(tabs)/live.tsx` owning all live voice, chat, archive, and outbox state, adding an `activeMode: 'voice' | 'chat'` toggle (default `'voice'`). Update `live-styles.ts`, `live-screen-header.tsx`, `voice-hero.tsx`, `live-screen-view.tsx`, `live-chat-list.tsx`, `live-composer-dock.tsx`, `live-composer.tsx`, `ask-asha-section.tsx`, `featured-phrase.tsx`, and `asha-minimize-control.tsx` to Bolo's warm light palette (`#F6F3ED` / `#FFFFFF` / `#A84428`). Keep `RealtimeVoiceButton` mounted across `Voice` ↔ `Chat` switches so an active live session never drops when viewing the transcript.

**Tech Stack:** React Native (Expo 57), TypeScript, `src/theme.ts` tokens, `lucide-react-native`, Jest + `@testing-library/react-native`.

**Spec:** `docs/superpowers/specs/2026-12-01-asha-live-option-a-design.md`

## Global Constraints

- Follow `docs/design-system.md`: light-only cream `#F6F3ED`, raised white paper `#FFFFFF`, rust `#A84428`, soft rust `#F6E2D7`, ink `#172523`, muted `#535D5A`, gold `#E7AC3D`, Georgia serif headings, Tiro Devanagari Hindi (`hindiType`), weights `400`/`600`/`700` only.
- Keep status bar `'dark'` on the light Asha screen.
- Never drop a live voice session or unbind the mic action when switching between `Voice` and `Chat`.
- Preserve AI consent flow, Live Translate entry, Chat history / New chat / Clear chat, offline/missing-config voice fallback, phrase saving, word definition sheet, floating minimize/expand, and accessibility/large-text support.

## Review Focus

- **Session continuity across Voice ↔ Chat toggle:** Switching from Voice to Chat and back during an active call must keep `RealtimeVoiceButton` mounted and keep audio + `composerMicActionBound` intact.
- **No-consent state (`!aiConsent`):** Voice studio shows Asha's warm invite card + `Talk with Asha` primary rust button + `History` button without showing the `Voice | Chat` toggle or composer.
- **Missing live URL (`liveConfigError`):** Voice studio shows the warm setup card + `Type to Asha` button which switches smoothly into `Chat` mode and focuses the composer.
- **Suggestion chips in Chat mode:** Shown only when `!hasTranscriptMessages` (or opened via `Suggestions` at accessibility font sizes) so active conversations get full height.
- **Status bar & minimize cover:** Both use the light cream palette (`setStatusBarStyle('dark', true)` and light `AshaMinimizedCover` / `AshaMinimizeButton`).

---

### Task 1: Restyle `live-styles.ts`, `asha-minimize-control.tsx`, and `live-composer.tsx` to Warm Editorial Palette

**Files:**
- Modify: `src/components/live/live-styles.ts`
- Modify: `src/components/asha-minimize-control.tsx`
- Modify: `src/components/live-composer.tsx`

- [ ] **Step 1:** Update `createLiveStyles` in `src/components/live/live-styles.ts` from dark `night` surfaces to Bolo's warm cream-and-rust palette (`background`, `paper`, `paperRaised`, `brand`, `brandSoft`, `ink`, `muted`, `line`, `lineStrong`), adding styles for the `Voice | Chat` segmented pill, compact `EN`/`HI` chip, calm Voice stage, live caption paper card, and 3-button bottom Voice dock.
- [ ] **Step 2:** Update `AshaMinimizeButton` and `AshaMinimizedCover` in `src/components/asha-minimize-control.tsx` to light paper/cream tokens.
- [ ] **Step 3:** Update `LiveComposer` in `src/components/live-composer.tsx` so placeholder text uses `colors.muted` and the send button icon uses `colors.white` on a rust `colors.brand` pill.

### Task 2: Wire `Voice | Chat` Mode, Clean Header, Calm Voice Stage, and Full-Height Chat View

**Files:**
- Modify: `src/app/(tabs)/live.tsx`
- Modify: `src/components/live/live-screen-types.ts`
- Modify: `src/components/live/live-screen-header.tsx`
- Modify: `src/components/live/voice-hero.tsx`
- Modify: `src/components/live/live-screen-view.tsx`
- Modify: `src/components/live/live-chat-list.tsx`
- Modify: `src/components/live/live-composer-dock.tsx`
- Modify: `src/components/live/ask-asha-section.tsx`
- Modify: `src/components/live/featured-phrase.tsx`

- [ ] **Step 1:** Add `activeMode: 'voice' | 'chat'` + `setActiveMode` + `endVoiceCall` in `src/app/(tabs)/live.tsx`; keep status bar `'dark'`; switch `focusAshaComposer` and `scrollToChat` to activate `'chat'` mode cleanly.
- [ ] **Step 2:** Redesign `LiveScreenHeader` to a single clean light row: serif `Asha` title, center `Voice | Chat` pill toggle (when `aiConsent`), right `EN`/`HI` language chip, optional Minimize button, and light Settings button.
- [ ] **Step 3:** Redesign `VoiceHero` as the full calm Voice studio stage (status pill `LISTENING · PRIVATE`, large centered Asha portrait with warm rust/gold rings, raised white live caption/status card, and 3-button bottom voice dock with Live Translate, rust Mic orb, and End/Chat control).
- [ ] **Step 4:** Update `LiveScreenView` so Voice mode shows `VoiceHero` and Chat mode shows `LiveChatList` + `LiveComposerDock` while keeping the Voice stage mounted (via `display: 'none'`) when in Chat mode so live calls never drop.
- [ ] **Step 5:** Update `LiveChatList`, `AskAshaSection`, `FeaturedPhrase`, and `LiveComposerDock` to light tones (`tone="light"` on `QueuedReportRow` & `RealtimeVoiceButton`, rust/cream icons, suggestion chips shown only when `!hasTranscriptMessages`).

### Task 3: Update Tests, Verify, Preview in iOS Simulator, and Commit

**Files:**
- Modify: `__tests__/live-runtime-regressions.test.tsx`, `__tests__/live-composer.test.tsx`, `__tests__/floating-asha-bubble.test.tsx` (as needed)

- [ ] **Step 1:** Run all live/asha Jest suites and update assertions for the new Warm Editorial Studio design and `Voice | Chat` toggle.
- [ ] **Step 2:** Run ESLint + TypeScript check on all modified files.
- [ ] **Step 3:** Preview live on the booted iPhone 16 Pro simulator (both Voice and Chat modes) and polish any spacing issues.
- [ ] **Step 4:** Commit cleanly on `desk/asha-live-option-a`.
