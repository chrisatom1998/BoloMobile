# Bolo design system

Rule one: keep the orange, serif, original look. Warm cream paper, rust brand, Georgia headings, Tiro Devanagari for Hindi, and Asha's portrait. No mascots, no new accent colours, no dark theme (Bolo is light-only).

Everything below lives in `src/theme.ts`. Screens use these tokens, never a raw size, weight or hex.

## Layout patterns

The structure follows a course-path app; the colours and type stay Bolo's.

- **Surfaces are flat and lifted.** Cards, list rows and chips are `paperRaised` with `...lift(c)` (one soft shadow) and no outline. Outlines stay only on things you type in or pick from: text fields, answer choices, segmented controls and `secondary` buttons.
- **Rust marks the current step.** Today’s illustrated lesson card and the week on Progress use `brand` with `...brandLift(c)`. The primary button on rust is white.
- **Today leads with one lesson.** Keep Plans, streak and Settings at the top. The ring beside the plan title counts finished lessons. Daily minutes appear below the title after the first practice. Due phrases have a separate Review now row. Use the lesson’s existing scene illustration, falling back to Asha’s matching pose when art is missing. Show the lesson number and duration or the part to resume. Start lesson and Continue open practice directly. Preview opens the illustrated introduction and keeps saved progress.
- **Up next** shows unfinished lessons as staggered white rows with scene thumbnails and curved connectors. See all lessons includes past lessons. Asha floats above the tabs when there is room. On small screens and at larger text sizes, her portrait moves beside Settings so the lesson can use the full screen. At accessibility text sizes, stack the controls and use full-width rows with straight connectors.
- **A lesson is three parts.** Every planned lesson has a "Before you start" page (a wide illustration of the situation or Asha’s pose if no illustration is available, the three parts with rough minutes, the phrases with play buttons, one rust Start button), then runs Hear it, Say it out loud, Reply to Asha. Hear turns put Asha on stage: her line in a lifted white speech bubble with Listen, 0.75× and Translate pills, her pose beside it. Unanswered choices and word tiles sit within thumb reach at the bottom edge. Below 760 pt in height or at accessibility text sizes, they scroll with the question to keep it in view. The speaking turn is one rust microphone with Skip on its left and Type on its right. The reply card shows the illustration for the current situation above its written cue. Warm-ups reuse the earlier lesson’s picture. Reply turns read as a chat: Asha's bubbles left in white, the learner's right in `brandSoft`, the missing word a dashed rust slot, earlier exchanges faded. The answer sheet is pinned at the bottom: forest check and title when right, the phrase with Listen and 0.75×, a "Good to know" note, and a gold "N in a row" pill. The finish screen leads with Asha's celebration pose, three stats, "Got it" and "Practice again" phrase chips, then one rust next step; a mistakes-only round is optional.
- **Badges.** In lesson lists a 28 pt circle marks a lesson: gold with a check when done, rust with a white numeral when current, `track` with a muted numeral otherwise.
- **The Plans chip pulls down a sheet** (`PlanPickerSheet`): a cream panel hanging from the top edge over a `scrim`, one lifted row per plan with the same badges, the plan on Today tinted `brandSoft`. Picking a plan saves it as `learnerProfile.focusPlanId`, which puts that plan first on the path until it is finished.
- **Chips** are white pills with the lift; the selected chip is ink.
- **Progress** outside Today is shown as a thin 6 pt bar on `track`, filled in rust.

## Type roles (`type`)

| Role | Face | Size / line | Weight | Use |
| --- | --- | --- | --- | --- |
| `display` | Georgia | 34 / 40 | 700 | Screen titles |
| `title` | Georgia | 26 / 32 | 700 | Hero card titles, lesson title |
| `headline` | Georgia | 20 / 26 | 700 | Section headings, list titles, prompts |
| `bodyLarge` | System | 17 / 24 | 400 | Asha's lines, lead text |
| `body` | System | 16 / 23 | 400 | Reading text |
| `label` | System | 16 / 20 | 600 | Buttons, chips, list names |
| `caption` | System | 13 / 18 | 400 | Metadata, helper text |
| `eyebrow` | System | 12 / 16 | 700, uppercase, 0.6 tracking | Kickers above titles |

- Weights are 400, 600 and 700 only. Georgia has no 800/900, so those smear.
- Hindi uses `hindiType(size)`: 28 for a hero phrase, 20 on cards, 17 inline. Never bold Devanagari.
- Numbers use `fontVariant: ['lining-nums', 'tabular-nums']` so Georgia's 0 does not read as o.
- Exceptions, each commented where used: tab-bar labels (11), decorative glyphs and numerals of 40 pt and up.

## Colour roles

- **Rust (`brand`)**: the brand, and the single primary action on a cream screen.
- **Gold**: celebration and streaks, and the action that sits on a rust surface.
- **Forest**: correct answers and success only. Never links, arrows or plain actions.
- **Ink**: text, and the selected state.

Selected means ink: an ink fill with white text on chips and segmented controls, or a 2 pt ink border with a check on choice cards. The current item in a list uses a `brandSoft` fill with a rust left bar.

## Buttons (`buttons`, `createButtonStyles`)

| Variant | Look | Use |
| --- | --- | --- |
| `primary` | Rust fill, white `label`, 52 pt, radius `md` | The one main action on a cream screen |
| `primaryOnBrand` | Gold fill, ink text (white fill on the Today card) | Only on rust surfaces |
| `secondary` | Paper fill, 1 pt `lineStrong` border, ink text | Again, Hint, Record pronunciation, settings actions |
| `quiet` | Text only, `brandText` | Links, Done, All plans |
| `positive` | Forest fill, white text | Only the "Got it" grade |

A screen shows at most one filled button besides `positive`. Spread the container into the pressable's style and the matching `*Text` style into its label.

## Spacing and radius

- `spacing`: `xs` 4, `sm` 8, `md` 12, `lg` 16, `xl` 24, `xxl` 32, and `gutter` 20 for screen side padding.
- `radius`: `sm` 10, `md` 14 (buttons), `lg` 20 (cards), `xl` 24, `xxl` 28, `pill` (chips).
- A raw value is allowed only with a comment saying why (for example a speech-bubble tail or a value a regression test pins).
