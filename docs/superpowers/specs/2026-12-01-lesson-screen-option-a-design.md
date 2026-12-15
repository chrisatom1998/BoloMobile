# Lesson Screen Redesign — Option A (Calm Editorial Card)

**Date:** 2026-12-01
**Figma reference:** `https://www.figma.com/design/brT8o88sZWdC6NFfQPXlLV` (Page `01 · Lesson Flow Redesign` → Option A)
**Primary file:** `src/app/scene/[id].tsx`

## Intent & Why

The current lesson screen stacks too many repeated headers, audio controls, and post-answer tool cards onto a single scrolling view. Learners have to scan past a heavy title + score bar, a crowded chat bubble, a duplicate learner reply bubble, and four stacked cards (result, save/audio, word unpack, and pronunciation) on every turn.

Redesigning around Option A keeps each turn calm, editorial, and scannable while preserving every learning feature on demand.

## Approaches Considered

- **Option A — Calm Editorial Card (Selected):** Minimal progress bar, one clean Asha prompt card, and a single unified bottom feedback sheet with on-demand `Listen`, `Unpack words`, and `Speak` actions. Best balance of calm visual hierarchy and fast turn-to-turn flow.
- **Option B — Two-Step Study Tabs:** Fixed-height card with `Overview | Unpack | Speak` tabs after answering. Adds extra tab chrome even on quick turns where the learner just wants to tap Continue.
- **Option C — Refined Dialogue Thread:** Keeps the chat-bubble metaphor and moves tools onto Asha's reply footer. Still grows vertically once multiple bubbles appear.

## Design Specification

All colors, typography, spacing, radii, and button styles use tokens from `src/theme.ts` and follow `docs/design-system.md`.

### 1. Minimal Top Bar
- Single compact row: circular `×` close button, segmented rust progress bar, and compact counter (`3/8`, or `Review 1/2` during missed-phrase review).
- Remove the full-size `sceneTitle` heading row and the `0 correct` pill from every turn. The lesson title moves into Asha's prompt card as a quiet muted subtitle.

### 2. Before Answer
- **Asha Prompt Card:** Raised white paper card (`radius.xl`, hairline `line` border) with Asha's small circular avatar (`34pt`), `Asha` label + muted lesson title subtitle, and a compact right-aligned audio cluster (`Listen` soft-brand pill + `0.75×` slow pill). Below: cleanly spaced Hindi (Devanagari + romanized) and English lines respecting `scriptPreference` and `englishFirstSetup`.
- **Prompt + Hint Row:** Serif prompt question (`headline`) paired with a circular `?` Hint icon button (`44pt` touch target) instead of a heavy text pill. Tapping toggles the hint text cleanly inline below.
- **Practice Area:** Spacious choice cards (or `WordOrderPractice` / `RecallRevealPractice` unchanged in behavior) with generous breathing room.

### 3. After Answer
- **No duplicate learner bubble:** Remove `learnerRow`/`learnerBubble`. The selected choice card highlights in Forest (`correct`) or Danger soft (`incorrect`) and reveals its English meaning inline.
- **Compact Asha Recap:** Once answered, Asha's prompt card collapses to a single compact summary row (avatar + Hindi + English) so the answered choice and feedback sheet stay comfortably on screen.
- **Unified Bottom Feedback Sheet:** Replaces the four stacked cards (`result`, `saveRow`, `wordTray`, `PronunciationRecorder`) and separate action bar with one clean pinned bottom sheet:
  - **Header row:** Eyebrow (`NATURAL CHOICE` / `NOT THAT ONE` / `CHECK THE WORD ORDER`), Asha's reply or English mistake feedback (and natural order block when needed for `wordOrder`), plus a circular `Save` bookmark button on the right (when `answerVisible`).
  - **On-Demand Tool Strip** (shown when `answerVisible`): Compact horizontal pills:
    - **Listen** (plays answer at `1×`; long-press or secondary `0.75×` option for slow replay)
    - **Unpack words** (opens a focused expandable panel or modal sheet showing the tappable Hindi word tokens that launch `WordDefinitionSheet`, disabled when `!aiConsent`)
    - **Speak** (opens a focused modal/drawer hosting `PronunciationRecorder`, shown when `aiConsent && !needsName`)
  - **Primary CTA:** Full-width `Continue` / `Finish` button (or side-by-side `Try again` + `Show answer` on a first incorrect choice).

### 4. Preserved Behaviors & Constraints
- Keep all lesson modes (`choice`, `wordOrder`, `recallReveal`), first-miss retry flow, missed-phrase review queue, name personalization step, completion screen, offline audio / AI consent gating, haptics, and VoiceOver / large-text accessibility.
- Keep `docs/design-system.md` rules: light-only palette, Georgia serif + Tiro Devanagari Hindi, max one filled non-positive primary button.
- Branching: build on a dedicated `desk/lesson-screen-option-a` branch and verify with `scene-*.test.tsx` + `BOLO_LIVE_API_URL=https://live.example.test npm run verify`.

## Calls Made by Agent (Confirm or Adjust)
- **Unpack words & Speak presentation:** Tapping **Unpack words** or **Speak** in the feedback sheet opens a clean inline expandable section inside the bottom sheet (or a lightweight modal sheet) so the user stays in context without leaving the turn. Default: **lightweight modal sheet** so the main lesson never scrolls vertically.
- **Slow audio on answered phrase:** Keep a compact `0.75×` pill next to `Listen` on Asha's prompt card, and inside the feedback tool strip keep `Listen` + `0.75×` accessible without adding a second row.
