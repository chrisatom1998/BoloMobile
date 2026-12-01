# Lesson Screen Option A (Calm Editorial Card) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the lesson screen (`src/app/scene/[id].tsx`) into Option A (Calm Editorial Card) — a minimal top bar, clean Asha prompt card that compacts after answering, no duplicate learner bubble, and one unified bottom feedback sheet with on-demand Listen, Unpack words, and Speak modal sheets.

**Architecture:** Extract the on-demand pronunciation modal into a focused `src/components/scene-speak-sheet.tsx` component (mirroring `WordDefinitionSheet`), then refactor `src/app/scene/[id].tsx` to replace the heavy header, chat bubble, duplicate learner bubble, and four stacked post-answer cards with the calm editorial layout and unified pinned bottom sheet. Update all scene tests to cover the redesigned structure and edge cases.

**Tech Stack:** React Native (Expo 57), TypeScript, `src/theme.ts` design tokens, `lucide-react-native`, Jest + `@testing-library/react-native`.

**Spec:** `docs/superpowers/specs/2026-12-01-lesson-screen-option-a-design.md`

## Global Constraints

- Follow `docs/design-system.md`: warm cream `#F6F3ED`, raised white paper `#FFFFFF`, rust `#A84428`, forest `#167366` (success only), ink `#172523`, Georgia serif headings, `hindiType()` for Devanagari (never bold), weights `400`/`600`/`700` only, tokens from `src/theme.ts`.
- Keep all lesson mechanics intact: `choice`, `wordOrder`, `recallReveal`, first-miss retry & `Show answer`, missed-phrase review queue, name personalization step, completion screen, offline audio, AI consent gating, haptics, and accessibility/large-text layouts.
- Preserve Maestro E2E compatibility (`scene-choice-0`, `Turn X of Y` accessibility/text match, `Save phrase`, `Continue`, `Finish`, `scene-completion-title`).
- Work on `desk/lesson-screen-option-a` and verify with `BOLO_LIVE_API_URL=https://live.example.test npm run verify`.

## Review Focus

- **Audio exclusivity across Speak modal:** Recording inside `SceneSpeakSheet` must still disable Asha's `Listen` / `Slow` buttons and answer playback (`pronunciationBusy`), and closing or switching turns must reset `speakSheetVisible` and clear activity safely.
- **Unpack words without `aiConsent`:** The `Unpack words` pill stays visible but disabled with a clear accessibility hint when `!aiConsent`, and never opens `WordDefinitionSheet`.
- **First-miss hidden answer (`choiceAnswerHidden`):** After a first wrong pick on a choice turn, the unified bottom sheet shows `NOT THAT ONE` + mistake feedback + `Try again` / `Show answer`, and hides `Save`, `Listen`, `Unpack words`, and `Speak` until the learner retries correctly or taps `Show answer`.
- **Large-text accessibility (`fontScale >= 1.6`):** The minimal top bar, Asha prompt card header, choice cards, and unified bottom sheet tool strip wrap/stack cleanly without clipping or overlapping.
- **Word Order incorrect state:** Still renders the `NATURAL ORDER` solution block cleanly inside the unified feedback sheet without needing a separate card.

---

### Task 1: Create On-Demand `SceneSpeakSheet` Component

**Files:**
- Create: `src/components/scene-speak-sheet.tsx`
- Test: `__tests__/scene-speak-sheet.test.tsx`

**Interfaces:**
- Consumes: `PronunciationRecorder` from `@/components/pronunciation-recorder`, `useSheetDismiss` from `@/components/sheet-exit`, `SavedPhrase` & `ScriptPreference` from `@/state/app-state-types`, theme tokens from `@/theme`.
- Produces: `export function SceneSpeakSheet({ lessonTitle, onActivityChange, onClose, onDismissed, reducedMotion, scriptPreference, target, visible }: SceneSpeakSheetProps): JSX.Element`

- [ ] **Step 1: Write the failing test in `__tests__/scene-speak-sheet.test.tsx`**
  - Verify `SceneSpeakSheet` renders target phrase (respecting `scriptPreference`), mounts `PronunciationRecorder` when visible, forwards `onActivityChange`, and invokes `onClose` when `Done` is pressed.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx jest __tests__/scene-speak-sheet.test.tsx`
- [ ] **Step 3: Implement `SceneSpeakSheet` in `src/components/scene-speak-sheet.tsx`**
  - Modal `presentationStyle="pageSheet"` using Bolo paper/cream tokens, serif header (`Practice speaking`), `Done` quiet button (`accessibilityLabel="Done, close speaking practice"`), phrase recap card, and `<PronunciationRecorder lessonTitle={lessonTitle} onActivityChange={onActivityChange} target={target} />`.
- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx jest __tests__/scene-speak-sheet.test.tsx`

### Task 2: Refactor `src/app/scene/[id].tsx` to Option A (Calm Editorial Card)

**Files:**
- Modify: `src/app/scene/[id].tsx`
- Test: `__tests__/scene-journey.test.tsx`, `__tests__/scene-consent-gating.test.tsx`, `__tests__/scene-audio-exclusivity.test.tsx`, `__tests__/scene-situation-autoplay.test.tsx`

**Interfaces:**
- Consumes: `SceneSpeakSheet` from `@/components/scene-speak-sheet`, `WordDefinitionSheet` from `@/components/word-definition-sheet`.
- Produces: Redesigned `SceneScreen` with:
  - Minimal top bar (`scene-progress-header`: `scene-close`, `beatSegments`, compact `3/8` / `Review 1/2` counter with `accessibilityLabel="Turn 3 of 8"`).
  - `scene-asha-card` (before answer: Asha avatar, `Asha` + muted `activeScene.title`, `Listen` + `0.75×` pills, Hindi/English lines) collapsing to compact `scene-asha-recap` (after answer).
  - Prompt header with circular `?` Hint icon button (`HelpCircle` icon, `44pt` target, `Show Asha’s hint` / `Hide Asha’s hint`).
  - No duplicate `learnerRow` / `learnerBubble`.
  - Choice cards keep white raised cards, Forest correct / Danger wrong states, and subtle dimming of unselected choices once answered.
  - Unified pinned bottom feedback sheet (`scene-feedback-sheet`) containing:
    - Result header (`scene-feedback` / `scene-result`) + `Save` bookmark button (`scene-save` when `answerVisible`)
    - On-demand tool strip (`scene-tool-strip` when `answerVisible`): `Listen`, `0.75×`, `Unpack words` (`scene-unpack-words`), and `Speak` (`scene-speak`, only when `aiConsent && !needsName`)
    - Action row (`scene-answer-actions`): `Continue`/`Finish` or `Try again` + `Show answer`
  - `WordDefinitionSheet` opened with `initialWord: null` when tapping `Unpack words`; `SceneSpeakSheet` opened when tapping `Speak`. Both close cleanly on `tryAgain()`, `next()`, and `replay()`.

- [ ] **Step 1: Implement the Option A layout and unified bottom sheet in `src/app/scene/[id].tsx`**
- [ ] **Step 2: Update `__tests__/scene-journey.test.tsx`, `__tests__/scene-consent-gating.test.tsx`, and `__tests__/scene-audio-exclusivity.test.tsx` to verify Option A behavior and all Review Focus edge cases**
- [ ] **Step 3: Run all scene tests**
  - Run: `npx jest __tests__/scene-speak-sheet.test.tsx __tests__/scene-journey.test.tsx __tests__/scene-consent-gating.test.tsx __tests__/scene-audio-exclusivity.test.tsx __tests__/scene-situation-autoplay.test.tsx`

### Task 3: Full Verification & Clean Commit

**Files:**
- Verify all modified/created files across lint, typecheck, full test suite, store/E2E/production checks.

- [ ] **Step 1: Run full project verify**
  - Run: `BOLO_LIVE_API_URL=https://live.example.test npm run verify`
- [ ] **Step 2: Check `git diff --stat` and commit cleanly on `desk/lesson-screen-option-a`**
