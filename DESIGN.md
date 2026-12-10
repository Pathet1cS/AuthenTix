# AuthenTix Design Direction (`DESIGN.md`)

> Single source of visual and interaction direction for AuthenTix.
> Adapted for AuthenTix from the **Platforma Cyber Club** reference (Behance case-study cover + hero preview).
> Scope note: Only a single cover + hero screenshot was provided as visual reference; lower sections, secondary views, modals, and mobile breakpoints extend the hero's measured tokens and departure-board geometry consistently.

Dial: ENERGY 3 / RHYTHM 2 / MOTION 1

---

## 1. Identity & Brand Soul

- **Product:** AuthenTix is a live-event ticketing marketplace where every ticket is an ERC-721 pass with organizer-enforced resale price caps and 30-second wallet-signed rotating entry QR codes.
- **Metaphor:** **Rave Poster Meets Venue Departure Board.** An atmospheric obsidian-and-ultraviolet poster canvas structured by a subtle vertical column grid and anchored by razor-sharp dark departure-board tables for live ticket inventory, resale caps, and gate check-in.
- **Personality:** Electric, high-contrast, venue-ready, engineered for instant price/availability scanning in dark halls and zero-friction door verification.
- **Logo & Wordmark (Owner Direction):** Square acid-lime monogram (`#D8F658`) containing a bold geometric `A` in deep obsidian ink (`#07060C`), paired with a heavy wide-set uppercase `AUTHENTIX` wordmark (`#F7F6FA`) and muted uppercase system descriptor (`LIVE TICKETING · ERC-721`).
- **Identity Motif:** **Sharp Departure-Board Frames + Acid-Lime Signal Blocks.** Data-dense ticketing surfaces (live event pricing, resale cap listings, and pass status) sit inside `1px`-bordered obsidian departure boards (`#100E1B`), while primary CTAs, active availability tags, and venue-entry callouts punch through in solid acid lime (`#D8F658`) with obsidian ink.
- **Swap Test:** Even with the `AUTHENTIX` name removed, the pairing of the deep purple/magenta/teal atmospheric wash, subtle vertical architectural grid, razor-sharp obsidian departure-board tables, and acid-lime signal blocks reads unmistakably as a live-event ticketing and venue-access platform.

---

## 2. Reference Translation (Platforma -> AuthenTix)

| Reference Element | Status in AuthenTix | Adaptation & Purpose |
|---|---|---|
| **Square Acid-Lime Monogram + Heavy Wordmark** | **Kept (Owner Direction)** | Replaces the previous framed ticket icon with a `32px x 32px` `#D8F658` square `A` monogram + bold `AUTHENTIX` wordmark. |
| **Purple / Magenta / Teal Atmospheric Backdrop** | **Kept (Owner Direction)** | Multi-stop dark radial washes (`#4E319F`, `#841A4B`, `#0D353F`) over `#07060C` ground, confined to the hero and atmospheric page canvas so data boards stay crisp and legible. |
| **Subtle Vertical Column Grid** | **Kept (Owner Direction)** | Ultra-low-opacity (`rgba(255, 255, 255, 0.04)`) vertical guide lines behind the hero and main canvas, reinforcing the departure-board poster geometry without competing with text. |
| **Acid-Lime Primary Accent & Signal Cards** | **Kept** | `#D8F658` with `#07060C` ink for primary CTAs (`Mint Ticket`, `Sign In`), live status tags, and the highlighted Venue / Protocol callout card. |
| **Dark Departure-Board Data Card (`PRICE PER HOUR`)** | **Kept & Adapted** | Rebuilt as AuthenTix's **Live Ticket & Resale Board** (`#100E1B` surface, crisp `1px` border, tabular prices, right-aligned ETH / cap values, and compact bottom highlight row). |
| **Sharp Rectangular Geometry & Technical Spec Chips** | **Kept** | `0px` to `4px` corners on buttons, boards, and hairline spec tags (`ERC-721 PASS`, `CAP ENFORCED`, `30S ROTATING QR`). |
| **Hot Pink CTA, Orange Starburst Stickers, Angled Marquee** | **Dropped (Owner Direction)** | Omitted to keep the palette disciplined, prevent promotional clutter, and preserve departure-board clarity for financial/on-chain actions. |

---

## 3. Theme & Color System

- **Theme Decision:** **Dark-first (Obsidian Departure Board on Atmospheric Poster Ground).** Matches the reference's club/venue poster environment and minimizes glare in dark concert venues. Inside the 30-second Entry QR modal, the QR matrix itself sits on a stark white optical frame (`#FFFFFF`) so venue gate scanners read it reliably.
- **Measured Reference Tokens:** Sampled directly from the reference image (`682 x 1024`) and checked against WCAG AA/AAA contrast floors.

```css
:root {
  /* Ground & Atmospheric Backdrop (Measured from Reference) */
  --surface-ground: #07060c;
  --surface-board: #100e1b;
  --surface-board-elevated: #171426;
  --surface-nav: rgba(7, 6, 12, 0.9);

  /* Atmospheric Radial Wash Stops (Owner Direction, Hero/Canvas Layer Only) */
  --wash-purple: #4e319f;
  --wash-indigo: #492d93;
  --wash-magenta: #841a4b;
  --wash-teal: #0d353f;
  --grid-line: rgba(255, 255, 255, 0.045);

  /* Borders & Hairlines */
  --border-subtle: rgba(255, 255, 255, 0.14);
  --border-strong: rgba(255, 255, 255, 0.28);
  --border-accent: rgba(216, 246, 88, 0.45);

  /* Typography on Dark Surfaces (WCAG AAA / AA Verified) */
  --text-primary: #f7f6fa;          /* > 17:1 on #100e1b */
  --text-secondary: #d4d2e3;        /* > 12:1 on #100e1b */
  --text-muted: #9d9bb5;            /* ~6.7:1 on #100e1b */

  /* Primary Brand Accent: Acid Lime (Measured: #d8f658) */
  --accent-lime: #d8f658;           /* ~15.4:1 on #100e1b */
  --accent-lime-hover: #c5e83a;     /* ~13.8:1 on #100e1b */
  --ink-on-lime: #07060c;           /* ~16.8:1 on #d8f658 */
  --ink-muted-on-lime: #1f2410;     /* ~12.5:1 on #d8f658 */

  /* Functional / Telemetry Accents */
  --accent-cyan: #43cae8;           /* ~10.3:1 on #100e1b (Measured: live counts, QR timer) */
  --status-success: #4ade80;        /* Verified on-chain, entry granted */
  --status-warning: #fbbf24;        /* Resale cap alert, expiring QR (< 10s) */
  --status-danger: #f87171;         /* Sold out, denied scan, RPC error */

  /* Optical QR Frame (Gate Scanner Requirement) */
  --qr-paper: #ffffff;
  --qr-ink: #07060c;
}
```

### Backdrop Layer Recipe (Owner Direction)
Apply the atmospheric wash as a single non-interactive background layer behind `<main>`, never on individual cards or form inputs:
```css
background-color: var(--surface-ground);
background-image:
  radial-gradient(60% 48% at 18% 14%, rgba(78, 49, 159, 0.62) 0%, transparent 70%),
  radial-gradient(50% 42% at 88% 18%, rgba(132, 26, 75, 0.48) 0%, transparent 68%),
  radial-gradient(55% 40% at 52% 82%, rgba(13, 53, 63, 0.55) 0%, transparent 72%),
  repeating-linear-gradient(
    to right,
    var(--grid-line) 0,
    var(--grid-line) 1px,
    transparent 1px,
    transparent calc(100% / 8)
  );
```

- **Contrast Discipline:** All readable UI copy sits over solid `#100E1B` boards, `#07060C` bars, `#D8F658` lime blocks (with `#07060C` ink), or dark areas of the backdrop where contrast remains `>= 4.5:1` for body text and `>= 3:1` for large display headings.

---

## 4. Typography

- **Display Typeface:** `Syne` (weights `700`, `800`) or `Archivo Black` / `Archivo` (`800`, `900`, wide/tight uppercase poster cadence).
  - **Reason:** Captures the reference's wide-stance, heavy geometric cyber-poster display headlines (`PLATFORMA`, `BOARD YOUR OWN PLATFORM`) with unmistakable architectural weight.
  - **Styling:** Uppercase for hero and section headers, tight leading (`0.95` to `1.05`), tracking `-0.02em`. Optional stroked-outline treatment (`-webkit-text-stroke: 1.5px var(--accent-lime); color: transparent;`) reserved strictly for the middle line of the main hero display headline (max 1 use per page).
- **UI & Body Typeface:** `DM Sans` (weights `400`, `500`, `600`, `700`).
  - **Reason:** Clean, compact geometric sans that keeps event descriptions, forms, and filter controls highly legible at `14px` to `16px`.
- **Technical / Departure-Board Typeface:** `JetBrains Mono` or `IBM Plex Mono` (`500`, `600`) with `font-variant-numeric: tabular-nums`.
  - **Reason:** Directly serves the departure-board metaphor for ETH prices, seat/pass counts, timestamps, `0x...` wallet/contract addresses, token IDs, and the 30-second QR countdown. Never used for large marketing headlines.

### Type Scale
| Role | Font | Size | Weight | Line Height | Tracking |
|---|---|---|---|---|---|
| Hero Display (`h1`) | `Archivo` / `Syne` | `clamp(2.5rem, 6vw, 4.75rem)` | `800–900` | `0.98` | `-0.02em` |
| Section Display (`h2`) | `Archivo` / `Syne` | `clamp(1.75rem, 3.2vw, 2.5rem)` | `800` | `1.05` | `-0.015em` |
| Board / Card Title (`h3`) | `Archivo` / `DM Sans` | `1.125rem` (`18px`) | `700` | `1.25` | `-0.01em` |
| Body Copy | `DM Sans` | `0.9375rem–1rem` (`15–16px`) | `400–500` | `1.55` | `0` |
| Departure-Board Figures | `IBM Plex Mono` | `1.125rem–1.5rem` (`18–24px`) | `600` | `1.1` | `0` (`tabular-nums`) |
| Micro Labels / Metadata | `IBM Plex Mono` | `0.75rem` (`12px`) | `500–600` | `1.2` | `0.06em` (uppercase) |

---

## 5. Layout Architecture & Component Language

### 1. Top Navigation Bar
- Sticky obsidian bar (`height: 64px`, `background: var(--surface-nav)`, `backdrop-filter: blur(10px)`, `1px solid var(--border-subtle)` bottom hairline).
- **Left:** `32px x 32px` acid-lime monogram square (`A` in `#07060C`) + bold `AUTHENTIX` wordmark + subtle `ERC-721` descriptor (hidden on small viewports).
- **Center:** Real AuthenTix routes only (`Events`, `Resale`, `My Tickets`, `Organizer Studio`). Active route uses `#F7F6FA` text with a `2px` acid-lime bottom indicator.
- **Right:** Runtime network indicator (`Hardhat 31337` or `Optimism Sepolia` in monospace) + sharp-corner acid-lime primary button (`Sign In` -> connected `0x...` wallet trigger).
- **Mobile (`< 960px`):** Collapses nav links into a `44px x 44px` menu trigger opening a full-height obsidian drawer (`Escape` closes, focus returns to trigger).

### 2. Asymmetric Hero & Live Departure Board (Desktop `>= 1080px`)
- **Container:** `max-width: 1280px`, `padding: 0 24px`, 2-column split (`1.15fr 0.85fr`, `gap: 32px`).
- **Left Column (Poster Headline & Actions):**
  - Compact acid-lime status tag (`ON-CHAIN TICKETING` or live event availability count) + muted monospace sub-status.
  - Stacked 3-line display `h1` matching the reference's typographic rhythm (e.g., Line 1 solid white, Line 2 lime-outlined, Line 3 solid acid lime).
  - Concise 2-line value statement explaining ERC-721 passes, organizer resale caps, and 30-second rotating entry QR.
  - Action pair: solid acid-lime primary CTA (`Browse Events` or `Mint Featured Pass`) + `1px` white-bordered dark secondary button (`View Resale Board`). Sharp `2px` radius, `min-height: 44px`.
  - Technical spec strip: up to 3 thin-bordered monospace chips (`ERC-721 OWNERSHIP`, `RESALE CAP ENFORCED`, `30S SIGNED QR`).
- **Right Column (Stacked Departure Board + Signal Callout):**
  - **Live Price & Availability Board (`#100E1B`, `1px solid var(--border-subtle)`):** Header (`LIVE TICKET BOARD` + live sync timestamp), horizontal rows separated by `1px` hairlines showing Event Name + Venue/Tier on the left and tabular ETH price / remaining supply on the right (alternating `#F7F6FA`, `#D8F658`, `#43CAE8` for tier scannability), plus a compact footer bar highlighting the active resale-cap rule.
  - **Acid-Lime Protocol / Venue Callout Card (`#D8F658` ground, `#07060C` ink):** High-contrast inverted block highlighting verified door entry (links directly to `My Tickets` / `30s Entry QR` or `Gate Scanner`).

### 3. Event Catalog & Filter Bar (Extrapolated from Hero System)
- Clean horizontal filter bar (`Search events`, category tabs, `Resale Eligible` toggle, Sort control) styled with sharp `2px` inputs and `1px solid var(--border-subtle)`.
- **Event Cards (`#100E1B`, `1px solid var(--border-subtle)`, `border-radius: 2px`):**
  - Top `16:10` event artwork frame (explicit `aspect-ratio: 16 / 10`).
  - Monospace date + venue line, bold event title, hairline divider, tabular ETH face value + remaining count, and full-width `Mint Ticket` action (`#D8F658` on hover/primary or crisp bordered action; disabled `Sold Out` state clearly marked).

### 4. Price-Capped Resale Board & My Tickets
- Tabular departure-board list (`#100E1B`) showing `Token #`, Event, Seller (`0x...`), Resale Price vs. Organizer Cap (highlighted in `#FBBF24` when at cap), and a working `Buy Resale Pass` button.
- **30-Second Entry QR Modal (`DynamicQRModal`):**
  - Obsidian modal frame (`#100E1B`, `1px solid var(--border-strong)`) with an embedded **stark white optical QR container (`#FFFFFF`)** so hardware/phone scanners read reliably.
  - Live tabular 30-second countdown bar (`#43CAE8`, switching to `#FBBF24` under 10s), explicit **Pause / Resume** control, `Copy QR Payload`, and `Escape` to close.

### Geometry, Elevation & Restraint
- **Border Radius:** Sharp architectural system: `0px` to `2px` on boards, cards, buttons, and inputs; `4px` max on modals and the `A` monogram square. No pill-shaped buttons or cards.
- **Shadows:** Flat hairline-bordered architecture (`1px solid var(--border-subtle)`). Elevation shadows apply only to modals, mobile drawers, and toast notifications.
- **Glassmorphism:** Limited to the sticky top navbar (`blur(10px)`) and modal overlay backdrop. All departure boards and cards remain opaque `#100E1B` for contrast.
- **Glow:** Zero decorative neon glow halos on buttons, cards, or text. Keyboard focus uses a crisp `2px solid #D8F658` outline with `2px` offset.
- **Icons:** Sharp geometric `16px–18px` line/solid SVGs tied directly to ticketing actions (`aria-hidden="true"`).

---

## 6. Motion, States, Copy & Accessibility

- **Motion (`MOTION 1`):** Crisp `140ms ease-out` color/border transitions on hover, focus, and active states; instant departure-board row highlighting; functional 30-second QR countdown bar (with Pause/Resume). No floating/bouncing animations or continuous marquee tickers. Respects `@media (prefers-reduced-motion: reduce)`.
- **Required UI States:** Every data surface (Events, Resale Board, My Tickets, Organizer Studio) provides:
  - **Loading:** Named status (`Loading on-chain events...`) + matching dark board skeleton rows.
  - **Empty:** Clear explanation + recovery action (`Reset Filters` or `Browse Events`).
  - **Error:** Clear failure reason + `Retry` action.
- **Copywriting:** Direct, technical, venue-ready copy. No em dashes (U+2014), no AI marketing buzzwords, no fabricated statistics or fake testimonials. Every CTA names the concrete action (`Mint Ticket`, `Buy Resale Pass`, `Open Entry QR`, `Sign In`).
- **Accessibility & Mobile:** Full keyboard navigation (`Tab`, `Enter`, `Space`, `Escape`), visible `#D8F658` focus ring, native `<button>` and `<a href>`, `cursor: pointer` on enabled controls (`cursor: not-allowed` on disabled), `>= 44px` mobile tap targets, zero horizontal overflow across `375px` to `1440px`.

---

## 7. Design Decision Log

- **Why Obsidian + Purple/Magenta/Teal Atmospheric Wash + Subtle Vertical Grid?** Directly preserves the owner-selected visual signature from the Platforma reference while isolating text inside opaque `#100E1B` departure boards so readability stays AAA.
- **Why Square Acid-Lime `A` Monogram + `AUTHENTIX` Wordmark?** Follows owner direction to adopt the reference's bold, unmistakable club-poster brand lockup.
- **Why Acid Lime (`#D8F658`) + Cyan (`#43CAE8`) without Hot Pink CTAs or Orange Starbursts?** Retains the reference's high-energy poster punch and departure-board scannability while keeping the active palette focused and trustworthy for blockchain ticketing transactions.
- **Why Sharp `0px–2px` Corners and Tabular Monospace Data?** Translates the reference's departure-board aesthetic directly into AuthenTix's core jobs: comparing ETH prices, verifying resale caps, and scanning 30-second QR countdowns.
- **Why White Optical Frame Inside the Dark Entry QR Modal?** Guarantees reliable optical scanning at dark venue gates without breaking the dark-first identity.
