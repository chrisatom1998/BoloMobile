# Asha Live Chat Redesign — Option A (Warm Editorial Studio)

**Date:** 2026-12-01
**Figma reference:** `https://www.figma.com/design/brT8o88sZWdC6NFfQPXlLV` (Page `02 · Asha Live Redesign` → Option A)
**Primary files:** `src/components/live/live-screen-view.tsx`, `src/components/live/live-screen-header.tsx`, `src/components/live/voice-hero.tsx`, `src/components/live/live-composer-dock.tsx`, `src/components/live/live-styles.ts`

## Intent & Why

The current Asha tab switches abruptly to a dark `#10201E` header while the rest of Bolo is warm cream paper (`#F6F3ED`). It also stacks too many controls on one view: title, minimize button, Private badge, settings gear, subtitle, English/Hindi segmented control, portrait stage, floating chat button, status text, Live Translate banner, suggestion chips, mic button, and text composer.

Option A unifies Asha with Bolo's warm cream-and-rust identity and cleanly separates **Voice** mode from **Chat** mode so neither crowds the other.

## Approaches Considered

- **Option A — Warm Editorial Studio (Selected):** Cream-and-rust palette, top `Voice | Chat` pill toggle, focused live portrait + caption card in Voice mode, clean transcript + composer in Chat mode.
- **Option B — Compact Header + Transcript:** Keeps voice and chat together on one screen with a slim top bar. Good for heavy texters, less calm for live voice calls.
- **Option C — Refined Night Voice Stage:** Keeps the dark `#10201E` canvas with a swipe-up transcript drawer. Keeps the visual split between Asha and the rest of the app.

## Design Specification

All colors, typography, spacing, and radii use `src/theme.ts` tokens and follow `docs/design-system.md`.

### 1. Unified Light Header
- Single clean row on cream (`background: #F6F3ED`): serif `Asha` title on the left, compact `Voice | Chat` pill toggle in the center (selected segment in `ink` with white text), and compact `EN` / `HI` language toggle pill + Settings icon button on the right.
- Minimize control stays available during an active live session without crowding the resting header.

### 2. Voice Mode (Default)
- **Status pill:** Single `brandSoft` pill showing live status + privacy (`READY · PRIVATE`, `LISTENING · PRIVATE`, `SPEAKING`).
- **Portrait stage:** Centered Asha portrait with warm rust/gold acoustic status rings.
- **Live caption card:** Clean raised white paper card (`radius.xl`, hairline border) showing `ASHA` / `YOU` eyebrow, Devanagari (`Tiro Devanagari Hindi`), and English translation.
- **Bottom voice dock:** Three clean circular controls — **Live Translate** (left), large rust **Tap to speak / Mute** orb (center), and **End call** (right) — plus one quiet helper caption underneath.

### 3. Chat Mode
- Switching the top toggle to **Chat** shows the full-height conversation transcript (`LiveChatList`) and the clean bottom composer (`LiveComposerDock`), without the giant voice hero pushing messages off-screen.
- Suggestion chips appear only when the chat is empty (or via a compact toggle), not permanently stacked above the composer.

### 4. Preserved Behaviors & Constraints
- Keep shared floating Asha voice session (`useAshaVoiceSession`), minimize/expand cover, AI consent gate, Live Translate entry, word-definition and phrase-picker sheets, and large-text / VoiceOver accessibility.
- Build in a second dedicated `desk/asha-live-option-a` branch after Lesson Screen Option A is done.
