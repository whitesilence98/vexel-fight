// src/ui/screens/lobbyScreen.ts
// Phase 4: Async Dojo Lobby screen backed by LocalAsyncTransport.
// 3-column viewport-locked layout (zero scrollbars, zero border-radius).

import { appStore } from "../../app/appStore.ts";
import { buildDojoScrollUrl, DEFAULT_LOADOUTS, LocalAsyncTransport } from "../../app/persistence.ts";
import type {
  AppState,
  DojoScroll,
  FighterSelection,
  GameModeId,
  GameplayBridge,
  MatchRuleset,
  MoveForgeLoadout,
  P2ControlType,
  ScreenController,
  StageThemeId,
} from "../../app/types.ts";
import { uiAudio } from "../../app/uiAudio.ts";
import {
  createBladeButton,
  createMiniCurveSvg,
  createStatBar,
  showToast,
} from "../components/bladeButton.ts";
import { FocusNav } from "../components/focusNav.ts";

const MODE_OPTIONS: { id: GameModeId; label: string }[] = [
  { id: "FORGE_CLASH", label: "FORGE CLASH" },
  { id: "VERSUS", label: "VERSUS" },
  { id: "LOBBY_DUEL", label: "DOJO DUEL" },
  { id: "TRAINING", label: "TRAINING" },
];

const ROUND_OPTIONS: (1 | 2 | 3)[] = [1, 2, 3];
const TIMER_OPTIONS: { value: 60 | 99 | 0; label: string }[] = [
  { value: 60, label: "60S" },
  { value: 99, label: "99S" },
  { value: 0, label: "INF" },
];
const FORGE_OPTIONS: { value: 0 | 10 | 15 | 30; label: string }[] = [
  { value: 10, label: "10S" },
  { value: 15, label: "15S" },
  { value: 30, label: "30S" },
  { value: 0, label: "OFF" },
];
const STAGE_OPTIONS: { id: StageThemeId; label: string }[] = [
  { id: "obsidian", label: "OBSIDIAN" },
  { id: "crimson", label: "CRIMSON" },
  { id: "neon", label: "NEON" },
  { id: "halftone", label: "HALFTONE" },
];
const P2_CONTROL_OPTIONS: { id: P2ControlType; label: string }[] = [
  { id: "CPU_1", label: "CPU 1" },
  { id: "CPU_3", label: "CPU 3" },
  { id: "CPU_5", label: "CPU 5" },
  { id: "LOCAL_2P", label: "2P LOCAL" },
  { id: "GHOST", label: "GHOST" },
];

export class LobbyScreen implements ScreenController {
  private readonly transport = new LocalAsyncTransport();
  private readonly bridge?: GameplayBridge;
  private root: HTMLDivElement | null = null;
  private focusNav: FocusNav | null = null;

  private p1CardHost: HTMLDivElement | null = null;
  private p2CardHost: HTMLDivElement | null = null;
  private rulesHost: HTMLDivElement | null = null;
  private rivalsHost: HTMLDivElement | null = null;
  private modeBadge: HTMLSpanElement | null = null;

  constructor(bridge?: GameplayBridge) {
    this.bridge = bridge;
  }

  mount(container: HTMLElement): void {
    const root = document.createElement("div");
    root.className = "shell-screen shell-interactive";
    root.style.cssText =
      "display:grid;grid-template-rows:52px 1fr 64px;gap:12px;padding:16px 24px;" +
      "background:linear-gradient(180deg,rgba(10,12,16,0.88) 0%,rgba(10,12,16,0.72) 55%,rgba(10,12,16,0.92) 100%);";

    // Header
    const header = document.createElement("div");
    header.className = "tac-panel";
    header.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;padding:0 18px;";

    const titleWrap = document.createElement("div");
    titleWrap.style.cssText = "display:flex;align-items:center;gap:14px;";

    const title = document.createElement("span");
    title.className = "tac-display";
    title.style.cssText = "font-size:20px;color:var(--accent-gold-bright);";
    title.textContent = "DOJO LOBBY // ASYNC DUEL";

    const badge = document.createElement("span");
    badge.className = "tac-micro-label";
    badge.style.cssText =
      "padding:3px 8px;border:1px solid var(--border-gold);color:var(--accent-gold);";
    this.modeBadge = badge;

    titleWrap.appendChild(title);
    titleWrap.appendChild(badge);

    const backHint = document.createElement("span");
    backHint.className = "tac-micro-label";
    backHint.textContent = "[ESC] BACK TO MENU";

    header.appendChild(titleWrap);
    header.appendChild(backHint);
    root.appendChild(header);

    // 3-Column Body
    const body = document.createElement("div");
    body.style.cssText =
      "display:grid;grid-template-columns:1fr 1.1fr 1.15fr;gap:14px;min-height:0;overflow:hidden;";

    // Left Column: Participants
    const leftCol = this.makeColumn("PARTICIPANTS // MATCHUP");
    const participantsWrap = document.createElement("div");
    participantsWrap.style.cssText =
      "display:grid;grid-template-rows:1fr auto 1fr;gap:8px;flex:1;min-height:0;";

    this.p1CardHost = document.createElement("div");
    this.p1CardHost.style.cssText = "display:flex;flex-direction:column;min-height:0;";

    const vsDivider = document.createElement("div");
    vsDivider.className = "tac-hazard-strip tac-display";
    vsDivider.style.cssText =
      "text-align:center;padding:4px 0;font-size:13px;color:var(--accent-gold-bright);" +
      "border-top:1px solid var(--border-subtle);border-bottom:1px solid var(--border-subtle);";
    vsDivider.textContent = "VS";

    this.p2CardHost = document.createElement("div");
    this.p2CardHost.style.cssText = "display:flex;flex-direction:column;min-height:0;";

    participantsWrap.appendChild(this.p1CardHost);
    participantsWrap.appendChild(vsDivider);
    participantsWrap.appendChild(this.p2CardHost);
    leftCol.body.appendChild(participantsWrap);

    // Center Column: Ruleset & Stage
    const centerCol = this.makeColumn("RULESET & STAGE");
    this.rulesHost = document.createElement("div");
    this.rulesHost.style.cssText = "display:flex;flex-direction:column;gap:10px;flex:1;min-height:0;";
    centerCol.body.appendChild(this.rulesHost);

    // Right Column: Dojo Scroll & Challenger Queue
    const rightCol = this.makeColumn("DOJO SCROLL & CHALLENGER QUEUE");
    const scrollTools = document.createElement("div");
    scrollTools.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    const copyBtn = createBladeButton({
      label: "COPY MY DOJO SCROLL URL",
      sublabel: "SHARE",
      accent: "p1",
      onClick: () => this.copyOwnScrollUrl(),
    });
    scrollTools.appendChild(copyBtn);

    const importRow = document.createElement("div");
    importRow.style.cssText = "display:grid;grid-template-columns:1fr auto;gap:6px;";

    const importInput = document.createElement("input");
    importInput.type = "text";
    importInput.placeholder = "PASTE SCROLL CODE OR URL...";
    importInput.style.cssText =
      "background:rgba(10,12,16,0.85);border:1px solid var(--border-sharp);" +
      "color:var(--text-primary);font-family:var(--font-mono);font-size:11px;" +
      "padding:8px 10px;outline:none;width:100%;";

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "blade-btn";
    importBtn.style.cssText = "width:auto;padding:8px 14px;font-size:12px;";
    importBtn.textContent = "IMPORT";

    const doImport = (): void => {
      const raw = importInput.value.trim();
      if (!raw) {
        showToast("PASTE A DOJO SCROLL CODE OR URL");
        return;
      }
      const decoded = this.transport.decodeScroll(raw);
      if (!decoded) {
        uiAudio.playCancel();
        showToast("INVALID DOJO SCROLL CODE");
        return;
      }
      uiAudio.playLockIn();
      appStore.addImportedScroll(decoded);
      appStore.setActiveScroll(decoded);
      importInput.value = "";
      showToast(`CHALLENGER LOADED: ${decoded.playerName}`);
    };

    importBtn.addEventListener("click", doImport);
    importInput.addEventListener("keydown", (e) => {
      if (e.code === "Enter") {
        e.preventDefault();
        doImport();
      }
    });

    importRow.appendChild(importInput);
    importRow.appendChild(importBtn);
    scrollTools.appendChild(importRow);

    const rivalLabel = document.createElement("div");
    rivalLabel.className = "tac-micro-label";
    rivalLabel.style.marginTop = "4px";
    rivalLabel.textContent = "STARTER RIVAL SCROLLS (1-CLICK SELECT)";
    scrollTools.appendChild(rivalLabel);

    this.rivalsHost = document.createElement("div");
    this.rivalsHost.style.cssText = "display:flex;flex-direction:column;gap:6px;flex:1;min-height:0;";

    rightCol.body.appendChild(scrollTools);
    rightCol.body.appendChild(this.rivalsHost);

    body.appendChild(leftCol.panel);
    body.appendChild(centerCol.panel);
    body.appendChild(rightCol.panel);
    root.appendChild(body);

    // Bottom Action Strip
    const footer = document.createElement("div");
    footer.className = "tac-panel";
    footer.style.cssText =
      "display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:center;padding:8px 14px;";

    const editBtn = createBladeButton({
      label: "EDIT FIGHTER / VRM",
      sublabel: "CHAR SELECT",
      accent: "p1",
      onClick: () => {
        uiAudio.playConfirm();
        appStore.setScreen("CHAR_SELECT");
      },
    });

    const startBtn = createBladeButton({
      label: "START MATCH",
      sublabel: "VS SPLASH",
      accent: "gold",
      onClick: () => {
        uiAudio.playLockIn();
        const cfg = appStore.buildMatchConfig();
        this.bridge?.setOutlineColor("p1", cfg.p1.auraColor);
        this.bridge?.setOutlineColor("p2", cfg.p2.auraColor);
        appStore.setScreen("VS_SPLASH");
      },
    });

    footer.appendChild(editBtn);
    footer.appendChild(startBtn);
    root.appendChild(footer);

    container.appendChild(root);
    this.root = root;

    this.focusNav = new FocusNav({
      items: [editBtn, startBtn],
      orientation: "horizontal",
      initialIndex: 1,
      onBack: () => appStore.setScreen("MAIN_MENU"),
    });
    this.focusNav.attach();

    this.onStateChange(appStore.getState());
  }

  unmount(): void {
    this.focusNav?.detach();
    this.focusNav = null;
    this.root?.remove();
    this.root = null;
    this.p1CardHost = null;
    this.p2CardHost = null;
    this.rulesHost = null;
    this.rivalsHost = null;
    this.modeBadge = null;
  }

  onStateChange(state: AppState): void {
    if (!this.root) return;
    if (this.modeBadge) {
      this.modeBadge.textContent = `${state.ruleset.mode.replace("_", " ")} // ${state.p2Control}`;
    }
    this.renderParticipantCard(this.p1CardHost, "P1 // HOST", state.p1, state.savedLoadouts, "var(--p1-cyan)", null);
    this.renderParticipantCard(
      this.p2CardHost,
      state.activeScroll ? `P2 // GHOST SCROLL` : `P2 // ${state.p2Control}`,
      state.p2,
      state.savedLoadouts,
      "var(--p2-crimson)",
      state.activeScroll
    );
    this.renderRuleset(state.ruleset, state.p2Control);
    this.renderRivals(state);
  }

  private makeColumn(heading: string): { panel: HTMLDivElement; body: HTMLDivElement } {
    const panel = document.createElement("div");
    panel.className = "tac-panel";
    panel.style.cssText =
      "display:flex;flex-direction:column;gap:10px;padding:12px 14px;min-height:0;overflow:hidden;";

    const head = document.createElement("div");
    head.className = "tac-micro-label";
    head.style.cssText =
      "padding-bottom:6px;border-bottom:1px solid var(--border-subtle);color:var(--accent-gold);";
    head.textContent = heading;

    const body = document.createElement("div");
    body.style.cssText = "display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;overflow:hidden;";

    panel.appendChild(head);
    panel.appendChild(body);
    return { panel, body };
  }

  private renderParticipantCard(
    host: HTMLDivElement | null,
    tag: string,
    fighter: FighterSelection,
    loadouts: MoveForgeLoadout[],
    accentCss: string,
    scroll: DojoScroll | null
  ): void {
    if (!host) return;
    host.innerHTML = "";

    const card = document.createElement("div");
    card.className = "tac-panel-steel";
    card.style.cssText =
      `display:flex;flex-direction:column;justify-content:space-between;gap:6px;padding:10px 12px;` +
      `border-left:3px solid ${accentCss};flex:1;`;

    const top = document.createElement("div");
    top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";

    const tagEl = document.createElement("span");
    tagEl.className = "tac-micro-label";
    tagEl.style.color = accentCss;
    tagEl.textContent = tag;

    const swatch = document.createElement("span");
    swatch.style.cssText =
      `display:inline-block;width:12px;height:12px;background:${fighter.auraColor};` +
      `border:1px solid var(--border-sharp);`;

    top.appendChild(tagEl);
    top.appendChild(swatch);

    const nameEl = document.createElement("div");
    nameEl.className = "tac-display";
    nameEl.style.cssText = "font-size:18px;color:var(--text-primary);line-height:1.1;";
    nameEl.textContent = fighter.avatarName;

    const loadout =
      scroll?.loadout ??
      loadouts.find((l) => l.id === fighter.loadoutId) ??
      DEFAULT_LOADOUTS[0]!;

    const metaEl = document.createElement("div");
    metaEl.className = "tac-micro-label";
    metaEl.textContent = `${fighter.archetype.toUpperCase()} // ${loadout.name}`;

    const bars = document.createElement("div");
    bars.style.cssText = "display:flex;flex-direction:column;gap:4px;margin-top:2px;";
    bars.appendChild(createStatBar("REACH", fighter.dna.reach, accentCss).el);
    bars.appendChild(createStatBar("STARTUP", fighter.dna.startup, accentCss).el);
    bars.appendChild(createStatBar("WEIGHT", fighter.dna.weight, accentCss).el);

    card.appendChild(top);
    card.appendChild(nameEl);
    card.appendChild(metaEl);
    card.appendChild(bars);
    host.appendChild(card);
  }

  private renderRuleset(ruleset: MatchRuleset, p2Control: P2ControlType): void {
    if (!this.rulesHost) return;
    this.rulesHost.innerHTML = "";

    this.rulesHost.appendChild(
      this.makeOptionRow(
        "MODE",
        MODE_OPTIONS.map((m) => ({
          label: m.label,
          active: ruleset.mode === m.id,
          onSelect: () => appStore.updateRuleset({ mode: m.id }),
        }))
      )
    );

    this.rulesHost.appendChild(
      this.makeOptionRow(
        "ROUNDS TO WIN",
        ROUND_OPTIONS.map((r) => ({
          label: `FT${r}`,
          active: ruleset.roundsToWin === r,
          onSelect: () => appStore.updateRuleset({ roundsToWin: r }),
        }))
      )
    );

    this.rulesHost.appendChild(
      this.makeOptionRow(
        "ROUND TIMER",
        TIMER_OPTIONS.map((t) => ({
          label: t.label,
          active: ruleset.timerSeconds === t.value,
          onSelect: () => appStore.updateRuleset({ timerSeconds: t.value }),
        }))
      )
    );

    this.rulesHost.appendChild(
      this.makeOptionRow(
        "FORGE INTERMISSION",
        FORGE_OPTIONS.map((f) => ({
          label: f.label,
          active: ruleset.forgeIntermissionSec === f.value,
          onSelect: () => appStore.updateRuleset({ forgeIntermissionSec: f.value }),
        }))
      )
    );

    this.rulesHost.appendChild(
      this.makeOptionRow(
        "STAGE THEME",
        STAGE_OPTIONS.map((s) => ({
          label: s.label,
          active: ruleset.stageTheme === s.id,
          onSelect: () => appStore.updateRuleset({ stageTheme: s.id }),
        }))
      )
    );

    this.rulesHost.appendChild(
      this.makeOptionRow(
        "P2 CONTROL",
        P2_CONTROL_OPTIONS.map((c) => ({
          label: c.label,
          active: p2Control === c.id,
          onSelect: () => {
            if (c.id !== "GHOST") appStore.setActiveScroll(null);
            appStore.setP2Control(c.id);
          },
        }))
      )
    );
  }

  private makeOptionRow(
    label: string,
    options: { label: string; active: boolean; onSelect: () => void }[]
  ): HTMLDivElement {
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;flex-direction:column;gap:4px;";

    const lbl = document.createElement("div");
    lbl.className = "tac-micro-label";
    lbl.textContent = label;

    const grid = document.createElement("div");
    grid.style.cssText = `display:grid;grid-template-columns:repeat(${options.length},1fr);gap:4px;`;

    for (const opt of options) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tac-tabular";
      btn.textContent = opt.label;
      btn.style.cssText =
        "padding:6px 4px;font-size:11px;font-weight:700;letter-spacing:0.06em;cursor:pointer;" +
        "text-transform:uppercase;outline:none;transition:background 100ms var(--snap-ease);" +
        (opt.active
          ? "background:rgba(212,175,55,0.22);border:1px solid var(--accent-gold);color:var(--accent-gold-bright);"
          : "background:rgba(10,12,16,0.72);border:1px solid var(--border-subtle);color:var(--text-secondary);");

      btn.addEventListener("click", () => {
        uiAudio.playHover();
        opt.onSelect();
      });
      grid.appendChild(btn);
    }

    wrap.appendChild(lbl);
    wrap.appendChild(grid);
    return wrap;
  }

  private renderRivals(state: AppState): void {
    if (!this.rivalsHost) return;
    this.rivalsHost.innerHTML = "";

    const builtIns = this.transport.listBuiltInRivals();
    const recentImported = state.importedScrolls.slice(0, 1);
    const list: DojoScroll[] = [...recentImported, ...builtIns].slice(0, 4);

    for (const rival of list) {
      const selected = state.activeScroll?.id === rival.id;
      const item = document.createElement("button");
      item.type = "button";
      item.className = "tac-panel-steel";
      item.style.cssText =
        `display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;` +
        `padding:8px 10px;text-align:left;cursor:pointer;outline:none;` +
        `border-left:3px solid ${rival.auraColor};` +
        (selected
          ? "border-color:var(--accent-gold);background:rgba(212,175,55,0.16);"
          : "");

      const info = document.createElement("div");
      info.style.cssText = "display:flex;flex-direction:column;gap:2px;min-width:0;";

      const name = document.createElement("span");
      name.className = "tac-display";
      name.style.cssText = "font-size:14px;color:var(--text-primary);";
      name.textContent = rival.playerName;

      const sub = document.createElement("span");
      sub.className = "tac-micro-label";
      sub.textContent = `${rival.archetype.toUpperCase()} // ${rival.loadout.name}`;

      info.appendChild(name);
      info.appendChild(sub);

      const preview = document.createElement("div");
      preview.style.cssText = "display:flex;align-items:center;gap:4px;flex-shrink:0;";
      const firstCurve = rival.loadout.curves[0];
      if (firstCurve) {
        preview.appendChild(createMiniCurveSvg(firstCurve, rival.auraColor, 58, 22));
      }

      item.appendChild(info);
      item.appendChild(preview);

      item.addEventListener("click", () => {
        uiAudio.playConfirm();
        appStore.setActiveScroll(rival);
        showToast(`RIVAL SELECTED: ${rival.playerName}`);
      });

      this.rivalsHost.appendChild(item);
    }
  }

  private copyOwnScrollUrl(): void {
    const state = appStore.getState();
    const loadout =
      state.savedLoadouts.find((l) => l.id === state.p1.loadoutId) ?? DEFAULT_LOADOUTS[0]!;
    const ownScroll: DojoScroll = {
      id: `p1-${Date.now()}`,
      playerName: state.p1.avatarName,
      archetype: state.p1.archetype,
      auraColor: state.p1.auraColor,
      loadout,
    };
    const url = buildDojoScrollUrl(ownScroll);
    uiAudio.playConfirm();

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard
        .writeText(url)
        .then(() => showToast("DOJO SCROLL URL COPIED"))
        .catch(() => showToast("SCROLL READY (CLIPBOARD BLOCKED)"));
    } else {
      showToast("DOJO SCROLL GENERATED");
    }
  }
}
