# MASTER SPECIFICATION: Full Game Shell, Menus, Lobby & Character Select (2.5D VRM Fighting Game)

## AGENT EXECUTION RULES (STRICT)
- Read `DESIGN.md` first and treat it as the single source of visual truth for all CSS, geometry, color tokens, and layout rules.
- **Phase 1 MUST be executed by a single agent.** Implement ONLY Phase 1 first, then STOP and wait for confirmation before starting Phase 2.
- **Do NOT** run `npm install`, `npm run build`, `tsc`, typechecks, linters, dev servers, or automated test scripts. Write clean, strict TypeScript directly.
- **Do NOT** modify or rewrite existing core gameplay combat logic (`combat/`, `rig/`, `forge/`). Connect strictly through `src/app/gameplayBridge.ts`.
- Zero `any` types. Zero `// TODO` stubs or placeholder screens. Zero per-frame `THREE.Vector3` / `THREE.Quaternion` / `THREE.Color` allocations inside camera or UI loops.
- **Optional Worker Split (Phases 2–4 ONLY):** After Phase 1 contracts (`types.ts`, `appStore.ts`, `theme.css`, `focusNav.ts`, `bladeButton.ts`) are frozen, independent screen files may be implemented in parallel ONLY if each worker strictly owns separate screen files and never edits Phase 1 shared files.
- After completing the active phase, output only: (1) files created/modified, and (2) exact browser visual checks to verify.

---

## 1. Role & Mission
Act as a Principal Game UI/UX Architect and Three.js Scene Director. Assuming core 2.5D VRM fighting gameplay, procedural IK, Move Forge, and the dual-channel post-process outline renderer are already operational, build the complete surrounding game shell: **Title Screen, Main Menu (Mode Select), Async Ghost Lobby / Challenge Room, Live 3D Character Select, Pre-Match VS Splash, Tabbed Pause & Keybind/Settings Overlay, and Post-Match Results Screen**.

---

## 2. Project Integration Placeholders
Map these directly to the existing repository on Phase 1:
- **Game Title:** `[GAME_TITLE: VRM STRIVE // FORGE & CLASH]`
- **Existing Engine Entry:** `[EXISTING_ENGINE_ENTRY: src/main.ts]`
- **UI Stack:** `[UI_STACK: Vanilla TypeScript + Modular CSS (match repo stack)]`
- **Existing VRM Loader:** `[VRM_LOAD_HOOK: loadFighterVRM(slot: 'p1' | 'p2', source: File | string): Promise<FighterPreviewHandle>]`
- **Existing Match Hooks:** `[MATCH_HOOKS: startMatch(config), resetMatch(), setPaused(paused), getMatchStats(), applyOutlinePreset(slot, preset)]`
- **Existing Move Forge Hook:** `[FORGE_HOOK: openMoveForge(slot, loadout, onSave)]`

---

## 3. Visual & Input Invariants (Enforced by `DESIGN.md`)
- Dark-glass translucent surfaces, `1px` architectural borders, brushed-gold primary focus, electric cyan P1 / crimson rose P2 rails, angled `clip-path` chamfers.
- **Strict zero `border-radius`**, **zero heavy drop shadows**, **zero visible scrollbars**, viewport locked to `100vw × 100vh`.
- **Unified Dual Input (`focusNav.ts`):** Every screen and modal must work seamlessly with Keyboard (`WASD`/Arrows navigate, `Enter`/`U` confirm, `Esc`/`Backspace` back, `Q`/`E` switch tabs) AND Mouse (hover syncs focus index, click confirms, drag-and-drop works on `.vrm` zones).

---

## 4. Persistent Single-Canvas 3D Camera Director (`src/app/cameraDirector.ts`)
Never recreate the `WebGLRenderer`, arena, or loaded VRM instances between screens. Smoothly damp camera position, lookAt target, FOV, and rim intensity per `AppScreen` (reusing module-scoped scratch vectors):
- **`TITLE`:** Slow dramatic low-angle orbit around two silhouetted VRM fighters facing off.
- **`MAIN_MENU`:** Wide asymmetric framing shifted right so the left `34%` blade menu sits over clean negative space.
- **`LOBBY`:** Elevated tactical establishing view with loaded challenger rigs idling on the arena floor.
- **`CHAR_SELECT`:** Twin pedestal framing (`P1` at `x = -1.6`, `P2` at `x = +1.6`, rotated 3/4 toward camera) leaving the center `48%` clear.
- **`VS_SPLASH`:** Fast snap-zoom Dutch-angle sweep across both fighters.
- **`IN_MATCH`:** Yields camera control completely to gameplay `CombatCamera`.
- **`POST_MATCH`:** Slow cinematic low-angle orbit around the winning VRM executing their victory pose and happy/confident BlendShape.

---

## 5. Screen FSM & Screen Specifications

### Application FSM (`src/app/appStore.ts`)
`TITLE` → `MAIN_MENU` → (`LOBBY` | `CHAR_SELECT` | `MOVE_FORGE` | `SETTINGS_MODAL`) → `VS_SPLASH` → `IN_MATCH` (+ `PAUSE_OVERLAY`) → `POST_MATCH` → (`IN_MATCH` [Instant Rematch] | `CHAR_SELECT` | `LOBBY` | `MAIN_MENU`).

### A. Title Screen (`src/ui/screens/titleScreen.ts`)
- Sharp centered architectural lockup (`[GAME_TITLE]`), subtle animated grid accent, and `"PRESS ANY KEY OR CLICK TO ENTER"`.
- First interaction unlocks Web Audio `AudioContext`, plays a crisp synth chime, and checks `?challenger=<base64>`: if present, surfaces a direct `"CHALLENGER SCROLL DETECTED — ENTER ARENA"` fast-track button.

### B. Main Menu / Mode Select (`src/ui/screens/mainMenu.ts`)
- Left `34%` angled blade menu + bottom-right mode telemetry card:
  1. **FORGE & CLASH** — 3-Round "Read & Adapt" duel with 15s between-round Move Forge intermissions.
  2. **VERSUS MODE** — Classic real-time 2.5D duel (`P1 vs CPU` or `P1 vs P2 Local`).
  3. **TRAINING DOJO** — Infinite timer, auto-refill HP/Tension, F1 Hitbox & Frame-Data strip, instant Move Forge access.
  4. **LOBBY & CHALLENGE ROOM** — Async Ghost Lobby with Dojo Scroll URL sharing & rival queue.
  5. **MOVE FORGE STUDIO** — Standalone curve editor to sculpt, name, and save 4-slot loadouts.
  6. **SYSTEM & CONTROLS** — Opens Settings & Keybind overlay.

### C. Lobby & Challenge Room (`src/ui/screens/lobbyScreen.ts`)
- Backed by a clean `LobbyTransport` interface (`LocalAsyncTransport` implemented via Base64 Dojo Scroll URLs; swappable for WebSockets later without touching UI).
- **3-Column Viewport-Locked Layout:**
  - **Left — Participants:** P1 Card (VRM name, archetype, Forge Style, Ready badge) vs P2 / Ghost Challenger Card (`CPU` / `Local 2P` / `Imported Ghost Scroll`).
  - **Center — Ruleset & Stage:** Mode (`Forge & Clash` / `Real-Time 2.5D`), Rounds (`1/2/3`), Timer (`60/99/∞`), Forge Intermission (`10s/15s/30s/Off`), Stage Theme (`Obsidian Grid`, `Crimson Foundry`, `Neon Rain`, `Pure Halftone`).
  - **Right — Dojo Scroll & Challenger Queue:** `"COPY MY DOJO SCROLL URL"` (encodes P1 archetype + 4 forged curves into `?challenger=...` + copy toast), `"IMPORT SCROLL CODE / URL"`, and 3 built-in starter rival scrolls selectable in one click.
- **Bottom Action Strip:** `EDIT FIGHTER / VRM` (`CHAR_SELECT`) and `START MATCH` (`VS_SPLASH`).

### D. Live 3D Character Select (`src/ui/screens/charSelect.ts`)
- Symmetric `26%` P1 (Left, Cyan) and `26%` P2 (Right, Crimson) tactical rails framing the unobstructed center `48%` 3D pedestal viewport.
- **Per-Fighter Controls:**
  1. **VRM Avatar Selector + Dropzone:** Preset strip (Procedural Mannequin + `[BUNDLED_VRM_PRESETS]` + session uploads) + direct drag-and-drop / click-to-upload `.vrm` zone with non-blocking loader and session cache.
  2. **Archetype & VRM DNA Bars:** Base archetype (`Rushdown`, `Heavy Sweeper`, `All-Rounder`) + compact tabular bars (`Reach`, `Startup`, `Weight`) reflecting measured VRM bone ratios.
  3. **Post-Process Aura Swatches:** 6 sharp swatches updating the fighter's live 3D silhouette outline color immediately.
  4. **Move Forge Loadout Picker:** Switch saved 4-slot Forge presets or jump into `"CUSTOMIZE CURVES"`.
  5. **P2 Control Mode:** `LOCAL 2P`, `CPU (LV.1–LV.5)`, or `GHOST SCROLL`.
- **Lock-In Sequence:** Triggers metallic synth lock-in SFX, flashes post-process outline (`counter` preset), sets VRM `angry` BlendShape, and snaps into combat guard stance. Both locked → 1s confirm beat → `VS_SPLASH`.

### E. Pre-Match VS Splash (`src/ui/screens/vsSplash.ts`)
- 2.2s anime diagonal split overlay (skippable after 0.6s) displaying fighter names, archetypes, signature forged move titles, Dutch-angle camera snap, and procedural impact boom before revealing gameplay HUD.

### F. Tabbed Pause, Command List & Settings (`src/ui/screens/pauseAndSettings.ts`)
- Opened via `Esc` during `IN_MATCH` (pauses simulation cleanly without exploding VRM SpringBones) or from Main Menu (`SYSTEM & CONTROLS`).
- Top `Q`/`E` tab bar:
  1. **PAUSE:** Resume, Restart Match, Open Move Forge (Training), Character Select, Lobby, Main Menu.
  2. **COMMAND LIST:** 5-button normals, Gatling tree, Roman Cancel/Burst rules, plus currently equipped Forged Specials rendered with crisp mini SVG curve thumbnails + frame data (`Startup / Active / Recovery / On-Block`).
  3. **CONTROLS:** Interactive P1 & P2 keybind remapper (`PRESS ANY KEY...` capture, duplicate-key guard, Reset Defaults, persisted to `localStorage`).
  4. **SYSTEM:** Master SFX Volume, UI SFX Volume, Post-Process Outline (`F2`), Render DPR Cap (`1.0 / 1.25 / 1.5`), Debug Hitbox Overlay (`F1`), Reduced Camera Shake.

### G. Post-Match Results (`src/ui/screens/postMatch.ts`)
- Translucent right/bottom tactical card over the live 3D victory orbit: Winner callout (`P1 WINS` / `P2 WINS` / `PERFECT`), round pips, tabular stats (Total Damage, Max Combo, Counter-Hits, Forged Specials Landed, Fastest Round).
- Focus defaults to **INSTANT REMATCH** (zero asset reload), followed by **ADAPT IN MOVE FORGE**, **COPY DOJO SCROLL**, **CHARACTER SELECT**, and **LOBBY / MAIN MENU**.

---

## 6. Zero-Asset UI Audio & Persistence
- **`src/app/uiAudio.ts`:** Pure Web Audio API synth (`playHover`, `playConfirm`, `playCancel`, `playLockIn`, `playVsClash`). Zero audio files.
- **`src/app/persistence.ts`:** Versioned, try/catch-guarded `localStorage` store (settings, P1/P2 keybinds, saved Move Forge loadouts, imported scrolls) + compact Base64 Dojo Scroll URL encoder/decoder.

---

## 7. Modular Directory Structure
```text
src/
  app/
    types.ts                 # Frozen Phase 1 contracts: AppScreen, MatchConfig, GameplayBridge, LobbyTransport
    appStore.ts              # Typed reactive store & screen FSM
    persistence.ts           # localStorage + Base64 Dojo Scroll URL codec
    cameraDirector.ts        # Persistent Three.js camera & lighting state director
    uiAudio.ts               # Zero-asset Web Audio UI synthesizer
    gameplayBridge.ts        # Adapter connecting shell UI to existing combat/VRM/outline modules
  ui/
    theme.css                # CSS variables & chamfered components matching DESIGN.md
    components/
      bladeButton.ts         # Angled blade button, toast, stat bar, mini SVG curve preview
      focusNav.ts            # Unified keyboard (WASD/Arrows/Q/E/Enter/Esc) + mouse focus manager
    screens/
      titleScreen.ts
      mainMenu.ts
      lobbyScreen.ts
      charSelect.ts
      vsSplash.ts
      pauseAndSettings.ts
      postMatch.ts
    uiManager.ts             # Screen mount/unmount orchestrator & global shortcut router
```

---

## 8. Phased Build & Post-Build `Impeccable` Polish Plan
- **Phase 1 (Single Agent — Freeze Shared Contracts):** Implement `src/app/types.ts`, `src/app/appStore.ts`, `src/app/persistence.ts`, `src/app/uiAudio.ts`, `src/app/cameraDirector.ts`, `src/ui/theme.css`, `src/ui/components/bladeButton.ts`, `src/ui/components/focusNav.ts`, and `src/ui/uiManager.ts`.
- **Phase 2 (Single Agent or Worker A):** Implement `src/ui/screens/titleScreen.ts`, `src/ui/screens/mainMenu.ts`, and the Settings + Keybind Remapper tabs of `src/ui/screens/pauseAndSettings.ts`.
- **Phase 3 (Single Agent or Worker B):** Implement `src/ui/screens/charSelect.ts` and `src/ui/screens/vsSplash.ts`.
- **Phase 4 (Single Agent or Worker C + Final Integration):** Implement `src/ui/screens/lobbyScreen.ts`, complete Pause + Command List tabs in `pauseAndSettings.ts`, `src/ui/screens/postMatch.ts`, `src/app/gameplayBridge.ts`, and minimal hook wiring in `[EXISTING_ENGINE_ENTRY]`.
- **Phase 5 (Post-Build Visual Pass via `Impeccable`):** Once all screens work cleanly in Vite, run against `DESIGN.md`:
  1. `/impeccable critique` on `charSelect.ts` and `lobbyScreen.ts` to verify 3D framing clearance and zero SaaS drift.
  2. `/impeccable bolder` on `titleScreen.ts`, `mainMenu.ts`, and `vsSplash.ts` to sharpen anime typography and diagonal blade impact.
  3. `/impeccable polish` + `/impeccable animate` across `theme.css` for crisp `90ms–160ms` arcade focus transitions.

Begin **Phase 1** now.
