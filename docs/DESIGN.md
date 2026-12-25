# Design System — Coach Watts Mobile

UI conventions for this app. Brand tokens originate in coach-wattz `BRANDING.md`; this doc covers how they're applied here. Update it when a convention changes — code should match this doc.

## Principles

1. **Field companion, not dashboard.** One decision per viewport; depth lives on web ("Open in Coach Watts").
2. **Two themes, one system.** Light and dark ship together. Default follows the OS (`userInterfaceStyle: "automatic"`); Settings → Appearance lets the athlete pick **System / Light / Dark** (persisted on-device via `Appearance.setColorScheme`). Every color in UI code goes through a **semantic token** (surface, card, border, text…) that resolves per theme — never a raw palette value like `bg-zinc-900` or `#09090b` in a component. Outdoor readability is the point: athletes use this in direct sunlight, where light mode wins. Enforce with `pnpm lint:theme`.
3. **Text is the default, icons are seasoning.** Sport glyphs and status colors aid scanning; avoid decorative icon noise.
4. **Skeletons, not spinners.** Full-screen loads show layout-matching skeletons. Spinners are only for small in-place waits (inline section loads, button loading states).

## Tokens

The palette is the web app's. To change a colour:

1. Change it in `shared/colors/tokens.json` in the web repo (coach) and copy the file to [`src/theme/tokens.json`](../src/theme/tokens.json).
2. Run `pnpm colors`. It writes the marked part of [`global.css`](../global.css) from [`src/theme/colors.ts`](../src/theme/colors.ts), which gives the values their names in this app.
3. Run the tests. They check contrast, and name the files that have to repeat a colour because they cannot import the theme: `app.json`, `app/+html.tsx` and the iOS widget.

In code, use the Tailwind class or `useThemeColors()`. There is no palette without a theme: a function outside React takes the theme, or returns the name of a colour (`SeriesColor`) that the chart looks up.

### Neutrals

| Semantic token | Dark | Light | Tailwind |
|---|---|---|---|
| surface (the page) | `#131715` | `#f1f3ee` | `bg-surface` |
| card | `#1b201e` | `#ffffff` | `bg-card` |
| border | `#2e3632` | `#dadfd8` | `border-border` |
| border-strong | `#465049` | `#b4bdb5` | `border-border-strong` (buttons, chips) |
| border-control | `#6d7872` | `#828b85` | `border-border-control` (text fields) |
| text-primary | `#e8ece9` | `#1f2923` | `text-text-primary` |
| text-body | `#d0d6d2` | `#333d37` | `text-text-body` |
| text-muted | `#a9b2ac` | `#535d57` | `text-text-muted` |
| tint-error | `#3f2b2b` | `#f7ebed` | `bg-tint-error` |
| tint-success | `#273b32` | `#eaf2ef` | `bg-tint-success` |

**Cards** are opaque (`bg-card`, no `/80`): the page is tinted, so a see-through card looks dirty. Both themes use a hairline `border-border` and no shadow.

### Brand green

| Token | Value | Tailwind | Use |
|-------|-------|----------|-----|
| brand action | `#206a4a` in both themes | `bg-brand-action` | Fill of buttons and selected controls |
| on brand | `#ffffff` in both themes | `text-on-brand`, `theme.onBrand` | Text and icons on `bg-brand-action`, and on any other full-strength fill |
| brand | dark `#6cbd96`, light `#206a4a` | `bg-brand`, `border-brand`, `text-brand` | Dots, underlines, selected outlines, tints (`bg-brand/10`), links |

### Accents: fill and foreground

- **As a fill** (`bg-*`, `border-*`, chart shapes) an accent has the web's chart colour of the theme.
- **As a foreground** (text, icon `tintColor`, spinners) it takes a darker shade on light and a lighter one on dark, so that it reaches 4.5:1 on the page and on cards.
- **Amber** is too pale for a thin line on a white card. Such a line uses `lineAmber`.

| Accent | Fill dark | Fill light | Foreground dark | Foreground light | Use |
|---|---|---|---|---|---|
| recovery | `#7aabee` | `#4c84d4` | `#8eb1e5` | `#33609f` | Rest and recovery |
| modify | `#e8c367` | `#e3b34c` | `#dcb163` | `#8a4812` | Changed sessions, warnings |
| danger | `#cf5560` | `#b03b4a` | `#e79a9a` | `#a5363d` | Errors, destructive actions |
| success | `#58a883` | `#2e815d` | `#6cbd96` | `#206a4a` | Confirmations |
| hydration | `#55b3c2` | `#2f8794` | `#6dbdb8` | `#2b7373` | Fluids |
| macro calories | `#e68a45` | `#d8703a` | `#e69a68` | `#a54d1b` | Nutrition |
| macro carbs | `#e8c367` | `#e3b34c` | `#dcb163` | `#8a4812` | Nutrition |
| macro protein | `#7aabee` | `#4c84d4` | `#8eb1e5` | `#33609f` | Nutrition |
| macro fat | `#9c8ae6` | `#7861bf` | `#b3a3e6` | `#7158b0` | Nutrition |

Tailwind: `bg-modify` is the fill, `text-modify` the foreground. JS: `theme.modify` and `theme.modifyOnSurface`.

**Rules:**

1. Never use a fill as text or as an icon colour. Use `useThemeColors().<accent>OnSurface`, the `text-*` class, or `<Spinner />`.
2. Don't use Tailwind's own palette (`text-red-400`, `bg-emerald-500`). It ignores the theme.

`src/theme/__tests__/brandContrast.test.ts` asserts the contrast of every foreground, of tinted chips and cards, of labels on fills and of the sport tiles, and that the files with colours agree.

### Zone ramp (Z1→Z7)

Shared by activity zone bars, planned zone rows, and the structure-profile silhouette. Access via `zoneColor(theme, index)` (0-based, clamps to last) or Tailwind `bg-zone-1` … `bg-zone-7`. Unknown intensity uses `theme.zoneNeutral` / `bg-zone-neutral`.

Z1 green, Z2 blue, Z3 amber, Z4 orange, Z5 red, Z6 purple, Z7 pink, unknown gray. The values are `data` in `tokens.json`, one set per theme.

### Plan block accents

Season timeline phase colours. Access via `blockTypeColor(theme, type)`, never a parallel hex map in feature code: PREP gray, BASE blue, BUILD amber, PEAK red, RACE purple, TRANSITION green.

## Icons

The same icons as the web app, drawn by the app itself so that iPhone and Android match.

- **`AppIcon`** draws a [Phosphor](https://phosphoricons.com) icon in its bold weight: `<AppIcon name="calendar-dots" size={18} tintColor={theme.textMuted} />`.
- **`SportIcon`** draws a sport as a white Material Symbols figure on a colored tile. Sports with an indoor or trail version get a small badge. Map a new sport in `src/components/sportLook.ts`, in line with the web's `activity-types.ts`. Tile sizes: 32 by default, 40 on detail screens, 28 in dense lists.
- **Tab bar:** images in `assets/images/tabs`, bold when closed and filled when open.
- **One meaning each:** `sparkle` only for AI, a lightning bolt only for power in watts, `fork-knife` for meals, `arrows-clockwise` for reload and sync. A wait is a spinner or a skeleton, not an icon. No emoji as an icon.
- **To add an icon,** put its name in `scripts/build-icons.mjs` and run the script. It writes `src/components/icons/paths.ts` and the tab images.

### Guardrail: `pnpm lint:theme`

`scripts/check-theme-tokens.mjs` walks every `.js/.jsx/.ts/.tsx` under `app/` and `src/` (skipping `src/theme/`, which owns the palette) and enforces two rules:

1. **Utility classes** — Tailwind's own palette (`zinc-900`, `green-400`) and the retired `text-white`, `text-ink`, `bg-surface-dark`.
2. **Colour literals** — `rgb()` and `rgba()` with numbers, and **any** 3-, 4-, 6-, or 8-digit hex colour, not an enumerated list. Until CW-348 this rule named only four dark neutrals (`#09090b`, `#27272a`, `#18181b`, `#3f3f46`), so every accent hex slipped through and shipped light-mode text between 1.74:1 and 3.79:1 — the exact failure the `*OnSurface` tokens exist to prevent. The check reported "ok" the whole time.

Comments are not scanned, since docs legitimately quote hex while explaining a token. Only *whole-line* `//`, `/* … */`, and JSX `{/* … */}` comments are skipped — a trailing `//` is never stripped, so `color: '#22c55e', // brand` is still caught.

**Allowlist.** Genuine exceptions live in an explicit `allowlist` map in the script, keyed by file **and pinned to the exact literals that file may use** — an allowlisted file is not a blanket exemption, so an accent hex added to one still fails. Every entry carries a `reason`. Add to it only when no token can apply:

| File | Literals | Why |
|---|---|---|
| `app/+html.tsx` | `#f1f3ee` `#131715` | Static `<head>` CSS for the web build, emitted as a string before React mounts — no theme context exists, and it drives `prefers-color-scheme` itself. |
| `app/(app)/invite.tsx` | `#000000` `#ffffff` | QR modules must stay pure black on pure white to hold the contrast scanners require. |
| `src/features/nutrition/BarcodeScannerModal.tsx` | `#ffffff` | Chrome over the live camera viewfinder — no theme surface behind the preview. |

The recurring shape of a legitimate exception is **ink on a surface that is not part of the theme** or **a colour that is never rendered**. If neither applies, use a token. On a full-strength `bg-brand-action` or `bg-danger` use `theme.onBrand`. On a fill in a foreground shade, which is pale in dark mode, use `theme.card` (the score pills of `WellnessScoreCard`).

## Type scale

- Screen title / greeting: `text-2xl font-semibold text-text-primary`
- Card/hero title: `text-2xl` (hero) or `text-lg` (compact) `font-semibold text-text-primary`
- Section header: `text-xs font-semibold uppercase tracking-widest text-text-muted` (e.g. "Coming up")
- Card label (kicker): `text-xs uppercase tracking-wide text-text-muted`
- Body / prose: `text-base leading-6 text-text-body`
- Row title: `text-base font-medium text-text-primary`
- Metadata line: `text-sm text-text-muted`, values joined with `' · '` (date · type · duration · TSS)

## Layout

- Screen padding: `px-6`, `pt-4`, bottom `pb-10`–`pb-12` on scroll content.
- Section spacing: `mt-8` between major sections, `mt-6` between blocks inside a flow.
- Cards: `rounded-xl` (hero cards `rounded-2xl`), `p-4`–`p-5`.
- List rows: either bordered cards (`mb-3 rounded-xl border`) for dedicated list screens, or hairline-divided rows (`border-b py-3`) for embedded teasers.

## Shared components — use these, don't hand-roll

All in [`src/components/`](../src/components):

- **`Button`** — the only way to render a full-width action button. Variants: `primary` (brand-action fill, white label), `secondary` (border-strong outline), `danger` (red outline and label). Handles loading spinner, disabled dimming (`opacity-50`), press feedback, and accessibility props. Pass margins via `className`.
- **`AppIcon`** and **`SportIcon`** — every icon, see [Icons](#icons).
- **`BottomSheet`** — bottom-anchored modal for forms / detail panes (grabber + scrim dismiss). Do not hand-roll `Modal` + top-pinned flex. Use `scroll={false}` when embedding native pickers.
- **`DateYmdField`** — calendar date control for YYYY-MM-DD values (native `@expo/ui` picker + optional +1/+3/+6 mo chips). Prefer this over typed date strings on create forms.
- **Sectioned choice menus** (e.g. Plan Adjust with This week + Season) — one `BottomSheet` with eyebrow sections and hairline action rows. Do **not** nest `ActionSheetIOS` / `Alert` menus for multi-group choices.
- **Plan generator** — thumb-first steps (Goal → Days → Volume → Sports → Timeline → Approach), then working → preview (phase glance with plan-block accents + first week with SportIcon). Prefer chip rows over dense strategy cards; Create goal leaves the generator for Goals EventGoalWizard.
- **EventGoalWizard** — type grid → (EVENT) multi-select calendar events → configure. Match web Create Goal payloads (`eventIds` for EVENT); AI suggest/review stay web.
- **`showActionSheet` / `ActionSheetPortal`** — short, single-level choice menus only (≤ ~5 options, one group). Mount `ActionSheetPortal` once at the root. Keep `Alert.alert` for true confirms (destructive / irreversible) only.
- **`Skeleton` / `ListSkeleton` / `DetailSkeleton`** — loading placeholders. New screens get a skeleton that roughly matches their loaded layout.

Inline text links (Retry, See all, Check in…): `text-sm font-semibold text-brand` on a Pressable with **`hitSlop={8}`** — every tappable target must reach ~44pt.

## States

- **Loading:** skeleton (see above). Warm-cache Today target is < ~2s.
- **Error:** red tinted card (`border-danger/40 bg-tint-error`, `text-danger`) with an inline brand-colored Retry link. Prefer friendly copy over raw API messages.
- **Empty:** honest one-liner in `text-text-muted` ("Waiting for sync…", "No upcoming planned workouts.") plus the relevant action. Never a blank screen.
- **Success/confirm:** green (`text-success`) inline text or state change; keep it near the triggering control. For meaningful habit actions that already occupy a dedicated flow (for example, logging a photo meal), the final screen may become a restrained completion state: one success haptic, a short checkmark transition, the real values added, and the updated daily context. No confetti, invented praise, badges, or detached celebratory toast.

## Haptic Feedback Map

Map haptic interactions uniformly across all screens. Use the helpers from `src/lib/haptics.ts`:

- **`hapticLight()`**: Chip selection (e.g. Log check-in options), segment selectors, +/- steppers, custom list item row presses, tab swaps.
- **`hapticSuccess()`**: Successful API actions, log submissions, accepted recommendations, successfully sent chat messages.
- **`hapticError()`**: Blocked form validation, API failures, authentication failure.

## Keyboard & Input Accessibility

To avoid keyboards layout overlap or blocking inputs:

- **Tab screens:** Use `useKeyboardOverlap` hook to adjust bottom padding dynamically on iOS (standard `KeyboardAvoidingView` behaves incorrectly inside bottom tab systems).
- **Dismiss interactions:** Wrap inputs/forms in a root dismissing `Pressable` that calls `Keyboard.dismiss()` to ensure taps on empty space hide the keyboard.
- **Standard screens:** Use standard `KeyboardAvoidingView` or `KeyboardAwareScrollView` for standalone screens (like Login or Athlete Profile).

## Standardized Press Animations

- Prefer **`AnimatedPressable`** (spring-scale + opacity press animation) over raw `Pressable` with `active:opacity-80` classes.
- Ensure all tappable surfaces (links, chips, triggers) have **`hitSlop={8}`** or higher, targeting a minimum touch dimension of **44pt**.

## Accessibility & Dynamic Type Scaling

- Primary CTAs go through `Button` (roles/labels/state included).
- Custom icon-only Pressables need `accessibilityRole="button"` + `accessibilityLabel`.
- **Dynamic Type Scaling Rules:**
  - **Enable Font Scaling:** Never set `allowFontScaling={false}` on `Text` or `TextInput` components.
  - **Max Font Multiplier:** Tight headers, badges, and fixed CTAs should specify `maxFontSizeMultiplier` (`MAX_FONT_SCALE_DEFAULT = 1.5` in `src/theme/typography.ts`, `MAX_FONT_SCALE_BADGE = 1.3`, `MAX_FONT_SCALE_HERO = 1.25`) to cap text growth where container overflow would break layout.
  - **Fluid Body Prose:** Body text and prose content allow unconstrained OS font scaling.
  - **Layout Resilience:** Text containers must use flexible padding (`py-3`, `min-h-[44px]`) and flex wrapping instead of fixed height classes (`h-10`, `h-12`) that clip when fonts scale up.
- **Reduce Motion Animation Rules:**
  - Use `useReduceMotion()` hook (`src/hooks/useReduceMotion.ts`) and guards (`reduceMotionGuard`, `reduceMotionScale`, `reduceMotionDuration`) for Reanimated styles and layout transitions.
  - **Press Animations:** `AnimatedPressable` automatically bypasses spring scale transforms and opacity pulses when Reduce Motion is enabled.
  - **Skeleton & Pulsing Components:** `Skeleton` placeholders settle at a static opacity (0.65) without continuous looping pulses under Reduce Motion.
  - **Typing & Streaming Indicators:** `TypingIndicator` freezes dot bounce loops at neutral position when Reduce Motion is active.
- **Maestro / e2e:** screen and sheet roots (and primary CTAs the suite must tap) also get stable `testID`s — naming, inventory, and when to update flows live in [e2e.md](./e2e.md) § Maintaining e2e. Labels may change with copy; `testID`s should not.

## Localization & Copy Policy

- **V1 Client Chrome is English-First:** Mobile UI labels, headings, CTAs, and tab titles use English copy.
- **Typed `src/i18n` Scaffold:** All new or updated chrome strings are routed through `src/i18n` (`t()`, `messages/en.ts`). Keys are stable and typed to support future catalog expansion (e.g. Tolgee / shared multi-language catalogs with web).
- **Server-Driven Localization:** Dynamic AI content (Coach chat messages, AI recommendations, workout step names, advice, notes) is generated in the athlete's language by the `coach-wattz` backend based on their user profile setting.
- **Chrome / Content Separation:** Client chrome labels should never prefix, wrap, or concatenate server-driven content in ways that assume English sentence structure or cause mixed-language presentation.


## Don'ts

- No raw hex in components — not just neutrals (`bg-zinc-900`, `#09090b`, `text-white`) but accents too (`#22c55e`, `#f87171`). Semantic tokens only, so both themes stay correct; `pnpm lint:theme` fails on any hex literal. **Exceptions** are the allowlist in `scripts/check-theme-tokens.mjs` (see [Guardrail](#guardrail-pnpm-linttheme)) — e.g. QR modules may use pure `#000000` / `#ffffff` for scanner reliability; wrap the pad in semantic `bg-card` chrome.
- No dark text on a brand-green button; labels are `text-on-brand`.
- No new one-off button styles — extend `Button` with a variant instead.
- No full-screen `ActivityIndicator` for initial loads.
- No CTL grids, Today calendar heatmaps, or dashboard clones (see [product-baseline.md](./product-baseline.md)). Athlete’s compact swipeable 12-week day-circle glance (Activity done/planned; Nutrition logged/gaps when tracking on) is allowed; keep it glance-scale (no streak gamification, no TSS/calorie heat legend).

## Typed numbers

Read numbers people type with `parseDecimal` (`src/lib/parseDecimal.ts`), never with `Number(...)`: many keyboards type a decimal comma, and `Number('27,5')` is `NaN`. `src/components/__tests__/sourceGuards.test.ts` fails on a new raw `Number(...)` over form state.
