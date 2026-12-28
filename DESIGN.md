---
name: "CodeCollab"
description: "Aura Fold: a luminous, connected workspace for coding, running, and explaining together."
colors:
  public-cloud: "#f8fbff"
  public-cloud-raised: "#fbfdff"
  ice-blue: "#e8f2ff"
  cobalt: "#1763ee"
  cobalt-hover: "#0f55d5"
  mineral-teal: "#12a99f"
  mineral-teal-deep: "#076e69"
  soft-lilac: "#8b67e8"
  navy-ink: "#101b34"
  muted-ink: "#526782"
  public-line: "#dbe6f4"
  app-light-bg: "#eef5fc"
  app-light-surface: "#f8fbff"
  app-light-soft: "#e8f1ff"
  app-light-line: "#d9e4f1"
  app-light-line-strong: "#bdcce0"
  app-dark-bg: "#0b1424"
  app-dark-surface: "#101d31"
  app-dark-raised: "#14243a"
  app-dark-soft: "#1b2d48"
  app-dark-card: "#1c2940"
  app-dark-text: "#f3f6ff"
  app-dark-muted: "#aab6cc"
  app-dark-line: "#33425a"
  app-dark-line-strong: "#56657d"
  app-dark-indigo: "#6c8cff"
  app-dark-indigo-text: "#8aa2ff"
  error-red: "#ef4444"
  destructive-red: "#f87171"
typography:
  display:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "clamp(3.35rem, 5.4vw, 5.8rem)"
    fontWeight: 800
    lineHeight: 0.94
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "clamp(2.25rem, 4vw, 3rem)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "normal"
  body:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.75
    letterSpacing: "normal"
  label:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 650
    lineHeight: 1.5
    letterSpacing: "normal"
  code:
    fontFamily: "ui-monospace, Cascadia Code, SFMono-Regular, Consolas, Liberation Mono, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.72
    letterSpacing: "normal"
rounded:
  metadata: "8px"
  brand-mark: "10px"
  control: "14px"
  card: "16px"
  tool: "18px"
  action: "22px"
  panel: "24px"
  canvas: "28px"
  pill: "9999px"
spacing:
  compact: "8px"
  control: "12px"
  component: "16px"
  cluster: "24px"
  frame: "32px"
  section-sm: "64px"
  section-lg: "96px"
components:
  button-public-primary:
    backgroundColor: "{colors.cobalt}"
    textColor: "#ffffff"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "48px"
  button-public-primary-hover:
    backgroundColor: "{colors.cobalt-hover}"
    textColor: "#ffffff"
  navigation-marketing:
    backgroundColor: "{colors.public-cloud-raised}"
    textColor: "{colors.navy-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 40px"
    height: "72px"
  card-floating-tool:
    backgroundColor: "{colors.public-cloud-raised}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.tool}"
    padding: "16px"
  card-dashboard-action:
    backgroundColor: "{colors.cobalt}"
    textColor: "#ffffff"
    rounded: "{rounded.action}"
    padding: "20px 22px"
    height: "132px"
  panel-recent-rooms:
    backgroundColor: "{colors.app-light-surface}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.panel}"
    padding: "28px"
  frame-dashboard:
    backgroundColor: "{colors.app-light-surface}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.canvas}"
    padding: "40px"
---

# Design System: CodeCollab

## Overview

**Creative North Star: "Aura Fold"**

CodeCollab is a cloud-white working field shaped by one slow, luminous fold. Ice blue carries cobalt, mineral teal, and soft lilac through the page like shared state moving between people and tools. The fold is architectural rather than ornamental: it creates the spatial field in which code, output, cursors, and whiteboard become one connected proof of the product.

The public landing page is always a neutral fixed-light environment. After authentication, the same vocabulary becomes a focused product shell: a minimal logo-and-avatar bar, a broad Launch Ribbon with Playground, Collab room, and Challenges, and context panels that change by destination. Users may select an airy Light theme or deep navy Dark theme for authenticated surfaces; that choice never recolors the public page or replaces the separate editor-theme setting.

Inside a room, Aura Fold becomes **Focus Fusion**: an opaque navy editor and terminal sit inside a restrained frosted shell. The command bar, activity rail, explorer, collaborator context, and transient menus carry the glass material; code, output, fields, and the whiteboard remain solid. This material hierarchy keeps the workspace premium without sacrificing long-session readability.

**Key Characteristics:**

- One luminous ice-blue fold is the dominant atmospheric field.
- Floating editor, output, and whiteboard surfaces form one routed mechanism.
- Cobalt identifies primary action, mineral teal identifies collaboration, and soft lilac extends the shared route.
- Manrope carries product voice; system monospace is limited to code and technical metadata.
- The landing is neutral fixed-light; authenticated surfaces support semantic Light and Dark themes.
- The authenticated shell stays minimal; navigation lives in the three-action Launch Ribbon and the avatar opens the Account console.
- The default room workspace is Focus Fusion: solid work surfaces framed by translucent cloud chrome.

## Colors

The palette is cool, luminous, and role-bound: cloud white and ice blue establish atmosphere, cobalt drives action, mineral teal carries collaboration, soft lilac completes the route, and navy keeps every surface legible.

### Primary

- **Cobalt:** Primary public actions, brand marks, focused routes, active navigation, selected controls, and Playground entry. Its darker companion is used for hover rather than introducing a new hue.

### Secondary

- **Mineral Teal:** Collaboration entry, participant identity, connected route nodes, and synchronized-presence cues. The deeper teal variant gives the authenticated Collab room action enough contrast for white text.

### Tertiary

- **Soft Lilac:** The third route point, supporting capability emphasis, and restrained spectral depth inside the fold. It is a connector, not a competing primary action.

### Neutral

- **Public Cloud / Raised Cloud:** The fixed-light landing canvas and its slightly brighter sticky navigation, footer, tool surfaces, and code field.
- **Ice Blue:** The fold, soft selected regions, capability icon wells, and cool hover fields.
- **Navy Ink / Muted Ink:** Primary propositions and secondary explanation on the public surface.
- **Light App Neutrals:** Airy blue-white background, cloud surface, and ice-soft selected state for the authenticated Light theme.
- **Dark App Neutrals:** Deep navy background, layered navy surfaces, pale text, muted blue-gray copy, and stronger structural lines for the authenticated Dark theme.
- **Error Red / Destructive Red:** Validation failure, save failure, sign out, removal, and other destructive or error semantics only.

### Named Rules

**The Fixed-Light Front Door Rule.** The public landing page always uses the neutral cloud-and-ice palette. Authenticated Light or Dark preference begins only inside the application shell.

**The Routed Color Rule.** Cobalt means primary action or focus, mineral teal means collaboration or another participant, and soft lilac extends the route. Reinforce every state with text, shape, or iconography rather than color alone.

**The Red Means Consequence Rule.** Red is reserved for destructive actions and error feedback. Never use it for promotion, decoration, ordinary selection, or positive emphasis.

## Typography

**Display Font:** Manrope (with `Segoe UI` and `sans-serif` fallbacks)

**Body Font:** Manrope (with `Segoe UI` and `sans-serif` fallbacks)

**Label/Mono Font:** system monospace (`ui-monospace`, `Cascadia Code`, `SFMono-Regular`, `Consolas`, `Liberation Mono`, `monospace`) for code and terse technical metadata

**Character:** Manrope is direct, bright, and technically credible without becoming severe. Tight tracking and heavy weight make the public proposition and dashboard greeting distinctive; the restrained mono layer keeps code, timing, filenames, shortcuts, and language metadata precise.

### Hierarchy

- **Display** (800, fluid from `3.35rem` to `5.8rem`, `0.94`): The two-line landing proposition, with short measures and tightly tracked lines.
- **Headline** (800, fluid from `2.25rem` to `3rem`, `1.02`): Landing section headings and the personalized dashboard greeting.
- **Title** (700, `1.25rem`, `1.35`): Recent-room headings and major application modules.
- **Body** (400, `1rem`, `1.75`): Product explanation and guidance; the landing introduction rises to `1.125rem/2rem`, while compact support copy falls to `0.875rem/1.5rem`.
- **Label** (600–750, `0.75rem`–`0.925rem`): Navigation, buttons, sidebar items, states, and metadata. Uppercase with wide tracking is reserved for short plan or machine labels.
- **Code** (400–750, `0.625rem`–`0.75rem`, `1.72`): Source code, filenames, output, timings, language names, cursor flags, and keyboard shortcuts.

### Named Rules

**The Human Voice First Rule.** Use Manrope for propositions, navigation, actions, and explanation. Use monospace only when the content behaves like code or machine context.

## Layout

The public hero is an asymmetric two-field composition inside a `1480px` maximum width. The proposition occupies the narrower left column (`0.72fr`); the wider right field (`1.28fr`) carries the connected workspace. The fold begins near `27%` of the viewport, arcs beyond the right edge, and holds the spatial relationship between the three floating tools. Later landing sections use a `1320px` maximum width and an intentionally staggered three-column workflow (`1.18fr / 0.78fr / 1fr`) connected by a visible route. Preserve that uneven rhythm and authored reading path.

Authenticated pages use a compact `64px` top bar containing only the original CodeCollab mark and the account avatar. Home uses a three-action Launch Ribbon above a wide Recent rooms panel and a narrow notifications/news rail. Challenges uses a current-attempt strip above a library-plus-progress canvas. Account alone uses a `230px` full-height management rail for Profile, Usage, Billing, and logout. The shell never repeats Home, Rooms, or Challenges in the top bar.

Room workspaces use a `58px` command bar above a continuous tool frame: `50px` activity rail, `240px`–`280px` explorer, flexible editor, and an optional `360px` context drawer. Output docks below the editor at `120px`–`58%` of the available workbench height. The editor owns the majority of the viewport; collaborators and AI share the contextual right side. Below `1280px`, context becomes an overlay drawer. Below `900px`, the explorer becomes a drawer and split editors stack. Below `640px`, outer gutters and radii collapse so one work surface remains primary.

At widths below `1024px`, the public hero becomes one column, the fold becomes a broad horizon, and the dashboard sidebar yields to the compact top bar. Below `768px`, workflow and action routes disappear while labeled content preserves their reading order in a stack. Below `640px`, floating tools become full-width relative blocks; output and whiteboard retain slight opposing insets to preserve spatial character. Outer gutters contract to `20px`, decorative geometry simplifies before content, and interactive targets remain at least `44px`.

### Named Rules

**The One Fold Rule.** One large fold carries the world. Do not add decorative waves, blobs, or gradients that compete with it.

**The Routed Workflow Rule.** Connections may bend and modules may stagger, but the route and DOM reading order must remain unambiguous.

**The Application Frame Rule.** Authenticated work always keeps the minimal logo-and-avatar bar. Home and Challenges use open canvases; only Account uses a management rail. Do not add redundant global navigation.

**The Solid Work Rule.** Glass belongs to the room shell and transient tools. Never place blur beneath code, output, whiteboard content, or form input text.

## Elevation & Depth

Aura Fold uses lifted tools over luminous tonal fields. Floating editor, output, and whiteboard surfaces receive crisp translucent borders plus broad blue ambient shadows; hover raises them by `5px` without turning them into glossy glass. The application uses fewer floating layers: the canvas receives one theme-aware ambient shadow, action cards lift above their route, and recent-room rows rely on tonal change and structural borders. Dark mode builds depth primarily from navy tonal steps rather than stronger shadow.

### Shadow Vocabulary

- **Brand Mark:** `0 8px 20px rgba(23, 99, 238, 0.22)` on the public cobalt mark; the authenticated mark uses the theme-aware companion shadow.
- **Primary Action:** `0 13px 30px rgba(23, 99, 238, 0.24)` at rest and `0 17px 36px rgba(23, 99, 238, 0.30)` on hover.
- **Floating Tool:** `0 26px 62px rgba(33, 77, 139, 0.16), 0 3px 10px rgba(33, 77, 139, 0.07)`; hover deepens only the ambient layer.
- **Light App Canvas:** `0 23px 58px rgba(35, 75, 132, 0.11)`.
- **Dark App Canvas:** `0 20px 52px rgba(2, 8, 20, 0.28)`.
- **Room Action:** `0 20px 38px rgba(19, 67, 139, 0.22)` at rest and `0 25px 45px rgba(19, 67, 139, 0.27)` on hover.

### Named Rules

**The Lifted Tool Rule.** Strong ambient depth belongs to floating work surfaces and primary action docks. Ordinary rows, fields, and navigation use tonal layering and borders.

**The Tonal Dark Rule.** In Dark mode, separate regions with background, surface, raised, soft, and line tokens before adding shadow.

Motion makes depth legible. The public copy enters over `700ms`; the tool stage follows over `850ms` with an `80ms` delay. The spectral fold drifts slowly over `18s`, while its route moves over `4.8s`. Routine hover and theme feedback stays between `160ms` and `240ms`. Under `prefers-reduced-motion`, animations run once and all animation and transition durations collapse to `0.01ms`.

## Shapes

The system uses softly rounded geometry with scale-based discipline. Metadata and cursor flags use `8px` or small directional corners; brand marks use `10px`–`11px`; controls use `12px`–`14px`; cards use `16px`; floating tools use `18px`; room actions use `22px`; major panels use `24px`; and the application canvas uses `28px`. Circles are reserved for route nodes, avatars, loading indicators, and continuous selection handles.

The fold is the exceptional shape: an oversized, asymmetric percentage curve that leaves the viewport. Smaller asymmetry is functional—rotated floating tools and a cursor flag's tight corner show direction or authorship. One-pixel cool borders keep pale surfaces crisp; Dark mode strengthens line contrast without changing the shape language.

**The Radius Ladder Rule.** Radius grows with spatial scale from metadata to control to tool to panel to canvas. Do not apply one generic radius everywhere.

**The Meaningful Asymmetry Rule.** Rotation, offset, and directional corners must communicate connection, authorship, or floating workspace depth; never add them as random decoration.

## Components

### Buttons

- **Primary public:** Cobalt fill, white bold text, gently curved edges (`14px`), `48px` height, and `20px` horizontal padding. Hover deepens to Cobalt Hover, lifts `2px`, and strengthens the ambient shadow; active presses down `1px`.
- **Primary app:** Cobalt opens Playground and retry flows; the selected Dark theme uses its lighter semantic cobalt. The Collab room action uses a mineral-teal gradient because collaboration is a distinct product path.
- **Secondary / quiet:** Transparent or ice-soft surface with navy or theme text. Hover uses the relevant cool tonal field, never another accent.
- **Focus:** Every interactive variant receives a visible `2px` cobalt outline with `2px` offset.

### Chips

- **Style:** Filenames, language labels, saved counts, plan metadata, and keyboard shortcuts use compact `8px`–`12px` geometry. Participant avatars are circular; cursor name flags use a directional `8px 8px 8px 2px` radius.
- **State:** Pair participant color with initials, a name, an icon, or explicit status. Color alone never carries identity or success.

### Cards / Containers

- **Floating tool:** Near-white, `18px` radius, cool translucent border, broad ambient shadow, and slight authored rotation. Editor, output, and whiteboard overlap the fold and remain visibly connected by the route.
- **Capability step:** Open rather than boxed-in by default; a `54px` tinted icon well and staggered position carry the hierarchy on the routed workflow.
- **Dashboard canvas:** Theme surface, `28px` radius, one ambient shadow, and an internal low-contrast fold.
- **Room action:** `22px` radius, at least `132px` tall, white text, cobalt or deep mineral-teal gradient, and a translucent `48px` icon well.
- **Recent rooms:** One bordered `24px` panel. Rows use `16px` tonal containers aligned to a timeline; loading, error, and empty states preserve the same panel footprint.

### Inputs / Fields

- **Style:** Solid theme surface, one-pixel mode-aware border, `12px`–`16px` radius, and at least `44px` height. Light inputs use white; Dark inputs use deep navy.
- **Focus:** Border shifts to semantic cobalt while the global focus outline remains visible.
- **Error / Disabled:** Errors combine explicit copy, red boundary, and a tinted field. Disabled controls retain their footprint and remain readable; reduced contrast must not make them disappear.

### Navigation

- **Marketing:** A sticky `72px` raised-cloud bar with backdrop blur, cobalt code mark, truthful anchor links, Sign in, and one cobalt Get Started action. Hide lower-priority links before shrinking targets.
- **Account rail:** A `230px` theme surface reserved for Profile, Usage, Billing, and a bottom-aligned logout action. It becomes a compact horizontal section selector on narrow screens.
- **Application bar:** A `64px` theme-aware bar with only the original CodeCollab mark on the left and account avatar on the right. The logo returns Home; the avatar opens Account.

### Connected Workspace

The signature proof is a spatial assembly of a rotated editor, output, remote cursors, and whiteboard crossing one animated fold. A crisp SVG route binds the tools with cobalt, mineral-teal, and lilac nodes. It demonstrates real collaboration mechanics—shared code, execution, presence, and explanation—rather than invented metrics or generic illustration.

### Theme Selector

Light and Dark app options are two selectable cards with at least `144px` height, icon, label, plain-language description, `aria-pressed`, and a visible selected check. The copy explicitly states that the landing page remains neutral. App-shell theme and editor/workspace theme are separate settings and must not overwrite each other.

### State, Motion, and Accessibility

Loading, ready, error, and empty states occupy stable regions so the page does not jump. Use `role="status"` for polite loading updates and `role="alert"` for failures. Preserve the skip link, semantic landmarks, explicit button labels, visible focus, `44px` targets, contrast in both themes, and the reduced-motion override. Motion may explain route and depth, but never gate content or state recognition.

## Do's and Don'ts

### Do:

- **Do** keep the public landing page fixed to cloud-white and ice-blue regardless of authenticated theme preference.
- **Do** use the real shared-code mechanism as the visual proof and keep editor, output, whiteboard, and people visibly connected.
- **Do** preserve one fold, the asymmetric routed workflow, the three-action Launch Ribbon, and the minimal authenticated bar.
- **Do** bind cobalt to primary action, mineral teal to collaboration, and soft lilac to supporting route depth.
- **Do** reserve red for destructive and error semantics, always reinforced by explicit copy or an icon.
- **Do** validate Light and Dark contrast, `44px` touch targets, visible focus, reduced motion, state stability, and mobile reading order.

### Don't:

- **Don't** add unrelated accent hues to routine controls or decorate the interface with detached backing plates.
- **Don't** replace the fold or connected route with decorative blobs, an equal card grid, or a generic centered hero.
- **Don't** let authenticated Light or Dark selection recolor the landing page or let editor-theme selection redefine the application shell.
- **Don't** use red as a brand accent, promotional color, ordinary hover, or selection state.
- **Don't** use monospace for marketing headlines or explanatory prose.
- **Don't** start rooms on the public landing page or invent pricing, metrics, testimonials, customers, generated faces, or unsupported capabilities.
