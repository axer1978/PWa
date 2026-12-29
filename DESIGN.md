# Design system

Confirmed by the owner on 2026-10-20. Write this file before any component, and change it before
changing the UI.

## Direction: six realms, many doors

Changed on 2026-12-24 (webcam-site layout) and 2026-12-25 (dark fantasy, more reasons to come back),
both at the owner's request. The layout stays that of a webcam site: a grid of rooms, filters down
the side, a room page with a big screen and a chat-like panel. The world is now dark fantasy: every
room is a doorway into one of six realms.

| Realm (`src/lib/realms.ts`) | Scene                                   |
| --------------------------- | --------------------------------------- |
| `court` The Moonlit Court   | A castle under a cold moon              |
| `wood` The Raven Wood       | Bare trees, green moon, a raven         |
| `crypt` The Candle Crypt    | Nested arches and a hundred candles     |
| `hall` The Velvet Hall      | Red curtains and an empty throne        |
| `chapel` The Drowned Chapel | A rose window over still water          |
| `garden` The Thorn Garden   | An iron gate, thorns, roses, a red moon |

Principles:

1. **Seductive through what's missing.** An empty throne, an open gate, a voice. Pictures never show
   people and are always safe for work, so they can appear before the age check.
2. **The pictures carry the colour.** The frame is near-black. Rose marks what you can act on.
3. **The room is a screen and a panel.** The screen answers to the sound. The panel logs what happens
   ("Room", "You") and holds the controls, near the thumb on a phone.
4. **Honest.** Rooms are recorded, interactive sessions. Never show "Live", viewer counts, countdowns
   on offers, or anything else that suggests a person or a deadline that isn't there.
5. **Discretion.** Pages before the age check show realms and how many rooms each has, never the
   rooms' names, tags or summaries.
6. **Calm motion.** Fades, a candle flicker, and light that follows the sound. With
   `prefers-reduced-motion`, none.

### Reasons to come back

| Hook                    | What it does                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| "Which realm is yours?" | Two questions on the home page lead to a realm. Runs in the browser; nothing is stored or sent. |
| Hidden endings          | Each room counts the endings you've found. Playing again keeps them. Gold is used only here.    |
| Continue                | The most recent unfinished room, first thing on the rooms page.                                 |
| Tonight's room          | One room a day, picked from the date (UTC), the same for everyone.                              |

## Tokens

All tokens are CSS custom properties in `src/lib/styles/tokens.css`. Components use tokens only,
never raw values. `tests/unit/design-tokens.test.ts` re-checks the contrast ratios below in CI.

### Colour: one dominant + one accent, and candle gold

| Token              | Value     | Role                                                                   |
| ------------------ | --------- | ---------------------------------------------------------------------- |
| `--color-dominant` | `#0D080C` | **Dominant.** Page background (near-black, slightly wine)              |
| `--color-accent`   | `#EE5577` | **Accent.** Primary actions, focus, active state, the countdown leader |

Everything else is a tint of the dominant or a shade of the accent, plus one gold for endings. The
accent is close to red, so errors never rely on colour: they use an icon and explicit wording.

| Token                    | Value     | Use                                                   | On bg           | On raised        |
| ------------------------ | --------- | ----------------------------------------------------- | --------------- | ---------------- |
| `--color-surface`        | `#160F15` | Cards, panels                                         | n/a             | n/a              |
| `--color-surface-raised` | `#20161E` | Inputs, pressed rows, sheets                          | n/a             | n/a              |
| `--color-fg`             | `#F5EDF0` | Primary text                                          | 17.3:1          | 15.3:1           |
| `--color-fg-muted`       | `#B8A6AF` | Secondary text                                        | 8.6:1           | 7.6:1            |
| `--color-fg-subtle`      | `#9C8A94` | Captions, metadata (still AA)                         | 6.1:1           | 5.4:1            |
| `--color-border-strong`  | `#7D6A75` | Input and control outlines (≥ 3:1, WCAG 1.4.11)       | 4.0:1           | 3.5:1            |
| `--color-border`         | `#35262F` | Decorative dividers only, never a control's only edge | 1.4:1           | 1.2:1            |
| `--color-accent-hover`   | `#F98AA2` | Accent hover                                          | 8.7:1           | 7.7:1            |
| `--color-accent-pressed` | `#DE4A6B` | Accent active/pressed                                 | 5.0:1           | 4.4:1            |
| `--color-gold`           | `#DCB56C` | Hidden endings, nothing else                          | 10.3:1          | 9.1:1            |
| `--color-on-accent`      | `#0D080C` | Text on accent fills                                  | 5.9:1 on accent | 5.0:1 on pressed |

**Dim mode** (player only, user-toggled) drops the house lights further:

| Token          | Value     | On `#000` |
| -------------- | --------- | --------- |
| `--dim-bg`     | `#000000` | n/a       |
| `--dim-fg`     | `#8C8C94` | 6.3:1     |
| `--dim-accent` | `#B8566F` | 4.6:1     |

Dim mode still meets AA. It's a brightness reduction, not a readability trade-off.

### Typography: two families

| Token          | Stack                                                                                             | Use                                                       |
| -------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `--font-brand` | `"Grenze Gotisch Variable", "Iowan Old Style", Georgia, serif`                                    | The name, countdown numerals, endings found: nothing else |
| `--font-ui`    | `"Instrument Sans Variable", "Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif` | Everything else                                           |

Both are SIL OFL, self-hosted from `@fontsource` packages (woff2, `font-display: swap`, CSP
`font-src 'self'`). Grenze Gotisch (a blackletter that stays readable): variable weight, used
at 500. Never set body text or controls in it. Instrument Sans: variable weight 400–700. Load only Latin subsets.

Type scale (px / line-height), mobile first:

| Token        | Size / LH | Family | Use                                                         |
| ------------ | --------- | ------ | ----------------------------------------------------------- |
| `--text-xs`  | 13 / 16   | UI     | Legal small print, captions                                 |
| `--text-sm`  | 15 / 24   | UI     | Secondary text                                              |
| `--text-md`  | 17 / 24   | UI     | Body, buttons                                               |
| `--text-lg`  | 20 / 32   | UI     | Lead paragraphs, choice labels                              |
| `--text-xl`  | 32 / 36   | UI     | Section titles, names                                       |
| `--text-2xl` | 40 / 44   | UI     | Page titles                                                 |
| `--text-3xl` | 64 / 64   | UI     | Home headline on big screens; the countdown numeral (brand) |

Rules: body text is 17px (iOS won't zoom inputs at ≥ 16px). UI weight is 450 for body and 600 for
buttons and labels. Uppercase is used only for small tracked labels (`letter-spacing: 0.12em`).
Measure is ≤ 64ch.

### Spacing: 8px scale

`--space-1: 8px`, `--space-2: 16px`, `--space-3: 24px`, `--space-4: 32px`, `--space-5: 40px`,
`--space-6: 48px`, `--space-8: 64px`, `--space-10: 80px`, `--space-12: 96px`.

Every margin, padding and gap is one of these. Borders (1–2px) and focus-ring offsets are the only
sub-8 values. The page gutter is `--space-2` at 375px and `--space-3` from 600px.

### Shape, depth, motion

- Radius: `--radius` 12px (inputs, notices), `--radius-lg` 24px (pictures, cards, choices),
  `--radius-pill` (buttons, chips, the menu). A `.bezel` frames a big picture or panel: 8px of tray,
  and curves that share a centre.
- `--color-glass` with a blur is for what floats over pictures: the menu and the labels on the screen.
- Depth comes from surface tints and 1px borders, **not shadows**. The only "shadow" is an accent
  glow on the active countdown leader (`0 0 24px` at 35% accent).
- Motion: `--dur-fast: 160ms`, `--dur-base: 320ms`, `--dur-slow: 800ms`;
  `--ease: cubic-bezier(0.32, 0.72, 0, 1)`. Fades, a slow push into a picture on
  hover, and sections that settle as they scroll in (`.rise`). Nothing is hidden until it moves. Under
  `prefers-reduced-motion: reduce`, all durations are 0 and the leader stops sweeping.
- Tap targets: `--tap-min: 48px` everywhere (above the 44px floor). Player choice buttons are
  `--tap-player: 72px` tall, full width.
- Focus: `outline: 2px solid var(--color-accent); outline-offset: 2px` on `:focus-visible`, on every
  focusable element. Never removed.

## Signature element: the countdown leader

A film-leader countdown: two concentric thin rings, a crosshair, a sweeping wedge and a large
blackletter numeral in the middle. It's the one thing the design is remembered by, and it does
real work:

| Where                     | Behaviour                                                                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Timer node** (player)   | The wedge sweeps once per second in accent; the numeral counts the seconds left; the whole leader is the tap target ("tap to …"). |
| **Choice with a timeout** | A small leader in the corner shows the time left before the default path.                                                         |
| **Loading** (any screen)  | Indeterminate: the wedge sweeps continuously with no numeral. This replaces spinners everywhere.                                  |
| **Session start**         | A 3-2-1 leader plays once while the first clip buffers (skipped if the clip is already ready).                                    |

Spec: an SVG with a 1px `--color-border-strong` outer ring and a 1px `--color-fg-subtle` inner ring,
a crosshair at 1px `--color-border`, and the wedge as an accent arc (`stroke-dasharray`) driven by
`AudioContext` time in the player, so it stays in sync with the audio. The numeral is
`--font-brand`, `--text-3xl`. The accessible name and live region announce "N seconds left" at
most every 5 seconds, so screen readers aren't flooded. **Reduced motion:** no sweep; a static arc
shows the fraction left and the numeral updates once per second.

## Layout

- Works from **320px** up. Room pages use the full width (max 1680px); reading pages (legal, account,
  sign-in) keep a 560px column.
- Menu: a floating glass pill at the top; on phones, a floating tab bar at the bottom.
- **Filters** (`SideNav`): a 240px column from 1000px, a sideways-scrolling row of chips below that.
- **Grid** (`RoomGrid`): two across on a phone, then as many tiles of at least 184px as fit.
- **Room**: from 1000px, the screen on the left and a 376px panel on the right, with more rooms below.
  On a phone, one screenful: screen, log, then controls at the bottom.

## Components and required states

Every component ships with all of these states where they apply: **default, hover, focus-visible,
active/pressed, disabled, loading, empty, error, long content.**

| Component      | Notes                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Button`       | `primary` (accent fill, on-accent text), `secondary` (strong border, fg text), `quiet` (text only, still 48px). Loading shows an inline mini leader and keeps the width. |
| `ChoiceButton` | Player only: 72px tall, full width, `--text-lg` label, left-aligned index (A/B/C). Long labels wrap to two lines, then truncate with an accessible full label.           |
| `TextField`    | Label always visible above; 48px height; strong border; error text below with an icon, linked via `aria-describedby`.                                                    |
| `Notice`       | Info / error / success, distinguished by icon and wording, all in neutral + accent.                                                                                      |
| `Leader`       | The signature element (above). Sizes: 24px (inline, inside buttons; rings and crosshair hidden), 96px (corner), 240px (timer node).                                      |
| `EmptyState`   | A title in display type, one line of guidance, one action.                                                                                                               |
| `RoomTile`     | A link: a 3:4 picture, the name and status under it. Badge top left, lock top right. A character with clips moves under the pointer, or in view on a touch screen.       |
| `RoomBanner`   | One room, larger: "Continue" and "Tonight's room".                                                                                                                       |
| `RealmMatch`   | The six realms as doors, and two questions that dim the ones ruled out. Real radio buttons; the answer is announced politely.                                            |
| `RoomScene`    | The picture of a room's place (`static/scenes`, made by `npm run scenes`). Nobody in it, safe for work. A room picks one of its realm's three with `scene`.              |
| `PageShell`    | Top bar + main + legal row. Sets the document title.                                                                                                                     |

## Content and copy

- Placeholder only in this repo: atmospheric, non-explicit demo names and choices over test tones. The
  owner adds real copy.
- Pre-gate copy is SFW and neutral. Nothing from `sessions/` or `content/` may appear before the
  age gate (checked by `npm run check:sfw` and `e2e/sfw.spec.ts`).
- Errors say what happened and what to do next, in plain words.

## Anti-slop block (never violate)

- Banned fonts: Inter, Roboto, Montserrat, Poppins, Space Grotesk.
- No purple/indigo gradients, no centered three-card grids, no cream+terracotta defaults, no
  0.1-opacity shadows.
- Two font families max. One dominant + one accent colour (gold for endings only). 8px spacing scale.
- Every state present: loading, empty, error, long content.
- Visible focus rings, 44px minimum tap targets, AA contrast, `prefers-reduced-motion` respected.
- Mobile-first. The player is the main use case: dark room, one hand.
- No CSS gradients. The light is in the pictures.
