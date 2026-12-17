// src/ui/screens/postMatch.ts
// Phase 4: Translucent bottom-right Post-Match tactical card leaving the
// live 3D victory orbit unobstructed.

import { appStore } from "../../app/appStore.ts";
import { buildDojoScrollUrl, DEFAULT_LOADOUTS } from "../../app/persistence.ts";
import type {
  AppState,
  DojoScroll,
  GameplayBridge,
  MatchStats,
  ScreenController,
} from "../../app/types.ts";
import { uiAudio } from "../../app/uiAudio.ts";
import { createBladeButton, showToast } from "../components/bladeButton.ts";
import { FocusNav } from "../components/focusNav.ts";

const FALLBACK_STATS: MatchStats = {
  winner: "p1",
  perfect: false,
  p1Rounds: 2,
  p2Rounds: 0,
  totalDamageP1: 0,
  totalDamageP2: 0,
  maxComboP1: 0,
  maxComboP2: 0,
  counterHitsP1: 0,
  counterHitsP2: 0,
  forgedLandedP1: 0,
  forgedLandedP2: 0,
  fastestRoundSec: 0,
};

export class PostMatchScreen implements ScreenController {
  private readonly bridge?: GameplayBridge;
  private root: HTMLDivElement | null = null;
  private focusNav: FocusNav | null = null;

  private winnerTitle: HTMLDivElement | null = null;
  private perfectBadge: HTMLSpanElement | null = null;
  private pipsHost: HTMLDivElement | null = null;
  private statsHost: HTMLDivElement | null = null;

  constructor(bridge?: GameplayBridge) {
    this.bridge = bridge;
  }

  mount(container: HTMLElement): void {
    const root = document.createElement("div");
    root.className = "shell-screen";
    root.style.cssText = "pointer-events:none;";

    const card = document.createElement("div");
    card.className = "tac-panel shell-interactive";
    card.style.cssText =
      "position:absolute;right:28px;bottom:28px;width:420px;max-height:calc(100vh - 56px);" +
      "display:flex;flex-direction:column;gap:12px;padding:16px 18px;" +
      "border-left:3px solid var(--accent-gold);overflow:hidden;";

    // Winner Callout Header
    const header = document.createElement("div");
    header.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:8px;" +
      "padding-bottom:8px;border-bottom:1px solid var(--border-subtle);";

    const titleWrap = document.createElement("div");
    titleWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;";

    const micro = document.createElement("span");
    micro.className = "tac-micro-label";
    micro.textContent = "MATCH RESULT";

    this.winnerTitle = document.createElement("div");
    this.winnerTitle.className = "tac-display";
    this.winnerTitle.style.cssText = "font-size:30px;line-height:1;color:var(--accent-gold-bright);";

    titleWrap.appendChild(micro);
    titleWrap.appendChild(this.winnerTitle);

    this.perfectBadge = document.createElement("span");
    this.perfectBadge.className = "tac-display";
    this.perfectBadge.style.cssText =
      "padding:4px 10px;font-size:13px;background:rgba(212,175,55,0.22);" +
      "border:1px solid var(--accent-gold-bright);color:var(--accent-gold-bright);display:none;";
    this.perfectBadge.textContent = "PERFECT";

    header.appendChild(titleWrap);
    header.appendChild(this.perfectBadge);
    card.appendChild(header);

    // Round Pips
    this.pipsHost = document.createElement("div");
    this.pipsHost.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:12px;";
    card.appendChild(this.pipsHost);

    // Tabular Stats Grid
    this.statsHost = document.createElement("div");
    this.statsHost.className = "tac-panel-steel";
    this.statsHost.style.cssText =
      "display:flex;flex-direction:column;gap:6px;padding:10px 12px;";
    card.appendChild(this.statsHost);

    // Action Stack (Default focus: INSTANT REMATCH)
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;flex-direction:column;gap:6px;";

    const rematchBtn = createBladeButton({
      label: "INSTANT REMATCH",
      sublabel: "ENTER",
      accent: "gold",
      onClick: () => {
        uiAudio.playLockIn();
        this.bridge?.resetMatch();
        this.bridge?.startMatch(appStore.buildMatchConfig());
        appStore.setScreen("IN_MATCH");
      },
    });

    const forgeBtn = createBladeButton({
      label: "ADAPT IN MOVE FORGE",
      sublabel: "CURVES",
      accent: "p1",
      onClick: () => {
        uiAudio.playConfirm();
        appStore.setScreen("MOVE_FORGE");
      },
    });

    const scrollBtn = createBladeButton({
      label: "COPY DOJO SCROLL",
      sublabel: "URL",
      accent: "p1",
      onClick: () => this.copyDojoScroll(),
    });

    const charSelectBtn = createBladeButton({
      label: "CHARACTER SELECT",
      sublabel: "VRM",
      onClick: () => {
        uiAudio.playConfirm();
        appStore.resetLocks();
        appStore.setScreen("CHAR_SELECT");
      },
    });

    const menuBtn = createBladeButton({
      label: "LOBBY / MAIN MENU",
      sublabel: "EXIT",
      accent: "p2",
      onClick: () => {
        uiAudio.playCancel();
        const mode = appStore.getState().ruleset.mode;
        appStore.setScreen(mode === "LOBBY_DUEL" ? "LOBBY" : "MAIN_MENU");
      },
    });

    const buttons = [rematchBtn, forgeBtn, scrollBtn, charSelectBtn, menuBtn];
    for (const btn of buttons) actions.appendChild(btn);
    card.appendChild(actions);

    root.appendChild(card);
    container.appendChild(root);
    this.root = root;

    this.focusNav = new FocusNav({
      items: buttons,
      orientation: "vertical",
      initialIndex: 0,
      onBack: () => {
        const mode = appStore.getState().ruleset.mode;
        appStore.setScreen(mode === "LOBBY_DUEL" ? "LOBBY" : "MAIN_MENU");
      },
    });
    this.focusNav.attach();

    this.onStateChange(appStore.getState());
  }

  unmount(): void {
    this.focusNav?.detach();
    this.focusNav = null;
    this.root?.remove();
    this.root = null;
    this.winnerTitle = null;
    this.perfectBadge = null;
    this.pipsHost = null;
    this.statsHost = null;
  }

  onStateChange(state: AppState): void {
    if (!this.root) return;
    const stats = state.lastMatchStats ?? this.bridge?.getMatchStats() ?? FALLBACK_STATS;

    if (this.winnerTitle) {
      const isP1 = stats.winner === "p1";
      this.winnerTitle.textContent = isP1 ? "P1 WINS" : "P2 WINS";
      this.winnerTitle.style.color = isP1 ? "var(--p1-cyan)" : "var(--p2-crimson)";
    }

    if (this.perfectBadge) {
      this.perfectBadge.style.display = stats.perfect ? "inline-block" : "none";
    }

    this.renderPips(stats, state.ruleset.roundsToWin);
    this.renderStats(stats);
  }

  private renderPips(stats: MatchStats, roundsToWin: number): void {
    if (!this.pipsHost) return;
    this.pipsHost.innerHTML = "";

    const makeSide = (label: string, won: number, color: string): HTMLDivElement => {
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;align-items:center;gap:6px;";

      const lbl = document.createElement("span");
      lbl.className = "tac-micro-label";
      lbl.style.color = color;
      lbl.textContent = label;
      wrap.appendChild(lbl);

      for (let i = 0; i < roundsToWin; i++) {
        const pip = document.createElement("span");
        pip.style.cssText =
          `display:inline-block;width:14px;height:6px;border:1px solid ${color};` +
          (i < won ? `background:${color};` : "background:transparent;");
        wrap.appendChild(pip);
      }
      return wrap;
    };

    this.pipsHost.appendChild(makeSide("P1", stats.p1Rounds, "var(--p1-cyan)"));
    this.pipsHost.appendChild(makeSide("P2", stats.p2Rounds, "var(--p2-crimson)"));
  }

  private renderStats(stats: MatchStats): void {
    if (!this.statsHost) return;
    this.statsHost.innerHTML = "";

    const rows: { label: string; p1: string; p2: string }[] = [
      {
        label: "TOTAL DAMAGE",
        p1: String(Math.round(stats.totalDamageP1)),
        p2: String(Math.round(stats.totalDamageP2)),
      },
      {
        label: "MAX COMBO",
        p1: `${stats.maxComboP1} HIT`,
        p2: `${stats.maxComboP2} HIT`,
      },
      {
        label: "COUNTER-HITS",
        p1: String(stats.counterHitsP1),
        p2: String(stats.counterHitsP2),
      },
      {
        label: "FORGED SPECIALS LANDED",
        p1: String(stats.forgedLandedP1),
        p2: String(stats.forgedLandedP2),
      },
      {
        label: "FASTEST ROUND",
        p1: `${stats.fastestRoundSec.toFixed(1)}S`,
        p2: "—",
      },
    ];

    for (const r of rows) {
      const row = document.createElement("div");
      row.style.cssText =
        "display:grid;grid-template-columns:1fr 72px 72px;align-items:center;gap:6px;" +
        "padding:2px 0;border-bottom:1px solid rgba(255,255,255,0.06);";

      const lbl = document.createElement("span");
      lbl.className = "tac-micro-label";
      lbl.textContent = r.label;

      const v1 = document.createElement("span");
      v1.className = "tac-tabular";
      v1.style.cssText = "text-align:right;font-size:12px;color:var(--p1-cyan);";
      v1.textContent = r.p1;

      const v2 = document.createElement("span");
      v2.className = "tac-tabular";
      v2.style.cssText = "text-align:right;font-size:12px;color:var(--p2-crimson);";
      v2.textContent = r.p2;

      row.appendChild(lbl);
      row.appendChild(v1);
      row.appendChild(v2);
      this.statsHost.appendChild(row);
    }
  }

  private copyDojoScroll(): void {
    const state = appStore.getState();
    const loadout =
      state.savedLoadouts.find((l) => l.id === state.p1.loadoutId) ?? DEFAULT_LOADOUTS[0]!;
    const scroll: DojoScroll = {
      id: `post-${Date.now()}`,
      playerName: state.p1.avatarName,
      archetype: state.p1.archetype,
      auraColor: state.p1.auraColor,
      loadout,
    };
    const url = buildDojoScrollUrl(scroll);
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
