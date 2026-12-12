# Learning Journey Polish Implementation Plan

> **For agentic workers:** Use Superpowers executing-plans and test-driven-development. Keep this branch isolated from main.

**Goal:** Refine PR #216 without undoing the winding path, expandable current step, plan sheet or Asha portraits.
**Architecture:** Pure lesson-id-to-pose mapping, decorative SVG connectors in normal row flow, clear non-color state markers, responsive clearance for the existing floating button, and shared shadow tuning.
**Tech Stack:** Expo SDK 57, React Native, existing react-native-svg, Jest.
**Spec:** Approved six-point design in the conversation: connecting lines, contextual artwork, play affordance, floating-button clearance, distinct states, softer shadows.

## Constraints
No dependency, audio, navigation, persistence or lesson-selection changes. Keep the first FlatList as first screen child, existing test IDs, warm theme, 44pt controls, accessible text and reduced motion. No release build or merge.

## Tasks
- [ ] Add tests for contextual pose selection, connector count, play indicator, upcoming marker, and large-text list clearance.
- [ ] Implement stable lesson-specific pose mapping, with a neutral conversation fallback for unknown lessons.
- [ ] Add decorative connectors in flow (straight at large text), preserve expand/collapse, and distinguish done/current/upcoming with check/play/number.
- [ ] Reserve scrolling space below the list when the floating portrait would overlap full-width or narrow rows.
- [ ] Soften the standard and brand shadow helpers and update design-system notes.
- [ ] Run focused Jest suites and BOLO_LIVE_API_URL=https://live.example.test npm run verify; inspect native screenshots at normal and maximum text. Do not claim verification without evidence.

## Review focus
Expanded cards and review row; first/last and completed lesson; custom lesson fallback; narrow screens and large text; minimized live session; no regressions in route or consent behavior.
