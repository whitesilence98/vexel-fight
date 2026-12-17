# DESIGN.md — VRM STRIVE // FORGE & CLASH

## 1. Visual Direction
Anime-tactical 2.5D fighting game HUD and menu shell layered over a live, persistent Three.js WebGL arena. Inspired by *Guilty Gear Strive* industrial metallurgy, razor-sharp HUD telemetry, and dark-glass architectural framing.

The 3D VRM fighters are always the primary visual hero. Every UI screen must leave unobstructed negative space around the characters and frame them with sharp diagonal blades, crisp `1px` rules, and high-contrast typography.

## 2. Hard Prohibitions (Anti-SaaS Guardrails)
Never introduce standard web/SaaS conventions during generation or `/impeccable` passes:
- **ZERO rounded corners:** `border-radius: 0` globally. Use angled chamfered cuts via `clip-path: polygon(...)` instead of rounded rectangles or pills.
- **ZERO heavy drop shadows:** No soft `box-shadow` elevation blurs. Separate layers with crisp `1px` border luminance, subtle hairline accents, and `backdrop-filter: blur(8px)`.
- **ZERO visible scrollbars:** Every screen is viewport-locked (`100vw × 100vh`, `overflow: hidden`). Hide scrollbars on any internal list (`scrollbar-width: none; ::-webkit-scrollbar { display: none; }`).
- **ZERO opaque full-screen backdrops:** Never cover the live 3D Three.js canvas with solid backgrounds (use dark-glass translucency and selective side rails so the arena stays alive).
- **ZERO generic SaaS widgets:** No rounded toggle switches, pill badges, soft pastel tags, or centered white modal cards.

## 3. Color Tokens
```css
:root {
  /* Surfaces */
  --bg-obsidian: #0a0c10;
  --surface-glass: rgba(10, 12, 16, 0.78);
  --surface-steel: rgba(20, 24, 33, 0.88);
  --surface-elevated: rgba(28, 34, 46, 0.94);

  /* Lines & Structure */
  --border-subtle: rgba(255, 255, 255, 0.12);
  --border-sharp: rgba(255, 255, 255, 0.28);
  --border-gold: rgba(212, 175, 55, 0.72);

  /* Brand & Fighter Accents */
  --accent-gold: #d4af37;       /* Active focus, primary confirm, brushed-gold trim */
  --accent-gold-bright: #f5d76e;
  --p1-cyan: #38bdf8;           /* Player 1 rail, aura, meter accent */
  --p2-crimson: #fb7185;        /* Player 2 / Ghost rail, aura, meter accent */
  --alert-counter: #ff4d4f;     /* Counter-Hit, high-tension warning, KO callout */
  --accent-forge: #ff8c00;      /* Move Forge active apex / Dust accent */

  /* Typography */
  --text-primary: #f1f5f9;
  --text-secondary: #94a3b8;
  --text-muted: #64748b;
}
```

## 4. Typography & Data Formatting
- **Display / Callouts / Blade Buttons:** Condensed bold uppercase sans-serif (`Barlow Condensed`, `Rajdhani`, or `Oswald` fallback), tight tracking (`0.06em`–`0.12em`), optional `-6deg` italic skew on action headers and blades.
- **UI Labels:** Clean geometric sans (`Inter` / `Space Grotesk`), crisp uppercase micro-labels (`10px–11px`, `letter-spacing: 0.14em`).
- **Telemetry / Frame Data / Timers:** Monospace with `font-variant-numeric: tabular-nums` so counters, startup/active/recovery blocks, and clocks never jitter horizontally.

## 5. Geometry, Framing & Component Language
- **Chamfer Cuts:** Standard cut size `10px–14px` on opposing corners (e.g., top-right and bottom-left).
- **Blade Buttons:** Left-aligned `3px` accent bar (`--accent-gold` on focus, `--p1-cyan`/`--p2-crimson` on fighter rails), diagonal right edge, immediate contrast flip on focus/hover.
- **Hazard & Mechanical Accents:** Subtle `45deg` diagonal stripe strips (`repeating-linear-gradient`) at low opacity (`0.15–0.25`) reserved strictly for Tension bars, Lock-In states, and Confirm banners.
- **Safe 3D Framing Zones:**
  - `MAIN_MENU`: Left `34%` blade rail; right `66%` open for VRM fighters.
  - `CHAR_SELECT`: Left `26%` P1 rail + Right `26%` P2 rail; center `48%` completely clear for twin 3D pedestals.
  - `POST_MATCH`: Compact bottom-right / right-side stats blade leaving the winning VRM orbit unobstructed.

## 6. Motion & Audio Feel
- **Anime Snap Timing:** Fast, crisp transitions (`90ms–160ms`, `cubic-bezier(0.16, 1, 0.3, 1)`). Avoid slow fades or bouncy spring easings on menu buttons.
- **Feedback Hierarchy:** Every focus move shifts the blade `6px` horizontally + plays a crisp 12ms tick; every Lock-In flashes the border to `--accent-gold-bright` + triggers the 3D fighter's post-process outline preset.
- **Dual Input Parity:** Active keyboard focus must look visually identical to mouse hover—never rely on browser default blue focus outlines.

## 7. Instructions for `/impeccable` Commands
- **`/impeccable critique`:** Audit specifically for 3D fighter visibility, keyboard-vs-mouse focus clarity, tabular-nums alignment, and any accidental SaaS softness (rounded edges, blurry shadows, scrollbars).
- **`/impeccable bolder`:** Push typography scale contrast, diagonal blade geometry, brushed-gold border accents, and sharp anime callout impact—never add neon rainbow gradients or clutter the center 3D viewport.
- **`/impeccable polish`:** Tighten pixel alignment, chamfer consistency, focus transitions, and responsive `1280×720` to `2560×1440` viewport fit without introducing vertical scrollbars.
- **`/impeccable animate`:** Keep animations GPU-composited (`transform`, `opacity`, `clip-path`) at snappy arcade timing (`<= 180ms`) so they never contend with the 60Hz Three.js render loop.
