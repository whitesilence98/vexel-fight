// src/main.ts
// Bootstrap: renderer, fixed 60Hz accumulator loop, fighter setup (fallback
// mannequins by default), HUD/AI/VFX/audio wiring, VRM hot-swap, debug overlay.

import * as THREE from "three";
import "./ui/styles.css";
import "./ui/theme.css";
import { FIXED_DT } from "./core/math.ts";
import { computeHitboxForChain } from "./combat/collision.ts";
import type { CapsuleSegment, MatchMode, PlayerSide } from "./core/types.ts";
import { createFallbackRig, loadVRMFromFile } from "./rig/vrmNormalizer.ts";
import { loadFBXFromFile, loadFBXFromUrl } from "./rig/fbxLoader.ts";
import { createStage, updateStage } from "./render/stage.ts";
import { FightCamera } from "./render/camera.ts";
import { VFXSystem } from "./render/vfx.ts";
import { DebugOverlay } from "./render/debugOverlay.ts";
import { PostOutlineRenderer } from "./render/postOutline.ts";
import { synthAudio } from "./audio/synthAudio.ts";
import { Fighter } from "./combat/fighterFSM.ts";
import { InputBuffer, KeyboardSource, P1_KEYS, P2_KEYS } from "./combat/inputBuffer.ts";
import { MatchManager } from "./combat/matchManager.ts";
import { FighterAI, VirtualInputSource, AI_KEYS } from "./ai/fighterAI.ts";
import { NET_KEYS, NetworkInputSource, WebRTCLobby, packInputs, type LobbyRole } from "./net/webrtcLobby.ts";
import { Hud, type HudState } from "./ui/hud.ts";
import type { NormalizedRig } from "./core/types.ts";
import { appStore } from "./app/appStore.ts";
import { CameraDirector } from "./app/cameraDirector.ts";
import { createGameplayBridge } from "./app/gameplayBridge.ts";
import { UiManager } from "./ui/uiManager.ts";
import { TitleScreen } from "./ui/screens/titleScreen.ts";
import { MainMenuScreen } from "./ui/screens/mainMenu.ts";
import { LobbyScreen } from "./ui/screens/lobbyScreen.ts";
import { CharSelectScreen } from "./ui/screens/charSelect.ts";
import { VsSplashScreen } from "./ui/screens/vsSplash.ts";
import { PauseAndSettingsOverlay } from "./ui/screens/pauseAndSettings.ts";
import { PostMatchScreen } from "./ui/screens/postMatch.ts";
import { CurveEditor } from "./forge/curveEditor.ts";
import { forgedMoveToBlueprint } from "./forge/frameBalancer.ts";

// ---------------------------------------------------------------------------
// DOM / renderer bootstrap
// ---------------------------------------------------------------------------

const appEl = document.getElementById("app")!;
const canvasHost = document.createElement("div");
canvasHost.id = "game-canvas-host";
appEl.appendChild(canvasHost);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
canvasHost.appendChild(renderer.domElement);

const stage = createStage();
const fightCamera = new FightCamera(window.innerWidth / window.innerHeight);
const vfx = new VFXSystem(stage.scene);
const debugOverlay = new DebugOverlay(stage.scene, appEl);
const postOutline = new PostOutlineRenderer(
  renderer,
  window.innerWidth,
  window.innerHeight,
  Math.min(window.devicePixelRatio, 2)
);

function resize(): void {
  const pr = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  fightCamera.setAspect(window.innerWidth / window.innerHeight);
  postOutline.resize(window.innerWidth, window.innerHeight, pr);
}
window.addEventListener("resize", resize);
resize();

// ---------------------------------------------------------------------------
// Fighters (fallback mannequins on boot; drag/drop .vrm hot-swaps the rig)
// ---------------------------------------------------------------------------

const keyboard = new KeyboardSource();
let p1Input = new InputBuffer("P1", P1_KEYS, keyboard);

const aiSource = new VirtualInputSource();
const netSource = new NetworkInputSource();
let p2Input = new InputBuffer("P2", P2_KEYS, keyboard);
let fighterAI: FighterAI | null = null;
let onlineRole: LobbyRole | null = null;

function makeFallbackFighter(side: PlayerSide, input: InputBuffer, x: number, facing: 1 | -1): Fighter {
  const rig = createFallbackRig();
  stage.scene.add(rig.root);
  return new Fighter(side, rig, input, x, facing);
}

let p1 = makeFallbackFighter("P1", p1Input, -2.2, 1);
let p2 = makeFallbackFighter("P2", p2Input, 2.2, -1);
let match = new MatchManager(p1, p2);
postOutline.registerFighter("p1", p1.rig.root);
postOutline.registerFighter("p2", p2.rig.root);

function rebuildFightersWithInputs(mode: MatchMode): void {
  const prevP1Rig = p1.rig;
  const prevP2Rig = p2.rig;
  p1 = new Fighter("P1", prevP1Rig, p1Input, p1.position.x, p1.facing);
  p2 = new Fighter("P2", prevP2Rig, p2Input, p2.position.x, p2.facing);
  match = new MatchManager(p1, p2);
  match.mode = mode;
}

function swapP2InputForMode(mode: MatchMode): void {
  if (mode !== "ONLINE") {
    onlineRole = null;
    netSource.clear();
    p1Input = new InputBuffer("P1", P1_KEYS, keyboard);
  }
  if (mode === "VS_AI") {
    p2Input = new InputBuffer("P2", AI_KEYS, aiSource);
    fighterAI = new FighterAI(aiSource);
  } else if (mode === "ONLINE") {
    fighterAI = null;
    if (onlineRole === "guest") {
      p1Input = new InputBuffer("P1", NET_KEYS, netSource);
      p2Input = new InputBuffer("P2", P1_KEYS, keyboard);
    } else {
      p1Input = new InputBuffer("P1", P1_KEYS, keyboard);
      p2Input = new InputBuffer("P2", NET_KEYS, netSource);
    }
  } else {
    p2Input = new InputBuffer("P2", P2_KEYS, keyboard);
    fighterAI = null;
  }
  rebuildFightersWithInputs(mode);
}

const lobby = new WebRTCLobby({
  onStatus: (text) => hud.setOnlineStatus(text),
  onConnected: (role) => {
    onlineRole = role;
    hud.currentMode = "ONLINE";
    swapP2InputForMode("ONLINE");
    match.resetRound();
    hud.setOnlineModalVisible(false);
  },
  onDisconnected: () => {
    onlineRole = null;
    netSource.clear();
  },
  onRemoteMask: (mask) => netSource.setMask(mask),
});

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

async function swapRig(side: PlayerSide, newRig: NormalizedRig): Promise<void> {
  const fighter = side === "P1" ? p1 : p2;
  stage.scene.remove(fighter.rig.root);
  fighter.rig.dispose();
  stage.scene.add(newRig.root);
  const replacement = new Fighter(side, newRig, fighter.input, fighter.position.x, fighter.facing);
  replacement.hp = fighter.hp;
  replacement.tension = fighter.tension;
  replacement.burst = fighter.burst;
  if (side === "P1") {
    p1 = replacement;
    postOutline.registerFighter("p1", p1.rig.root);
  } else {
    p2 = replacement;
    postOutline.registerFighter("p2", p2.rig.root);
  }
  match = new MatchManager(p1, p2);
  match.mode = hud.currentMode;
}

const DEFAULT_FBX_URL = "/models/fighter_20clips.fbx";

const hud = new Hud(
  appEl,
  {
    onVRMDrop: (side, file) => {
      const lower = file.name.toLowerCase();
      const loader = lower.endsWith(".fbx")
        ? loadFBXFromFile(file, side === "P2" ? 0xff6666 : undefined)
        : loadVRMFromFile(file);
      loader
        .then((rig) => swapRig(side, rig))
        .catch((err) => console.error("Avatar load failed:", err));
    },
    onVRMReset: (side) => {
      loadFBXFromUrl(DEFAULT_FBX_URL, side === "P2" ? 0xff6666 : undefined)
        .then((rig) => swapRig(side, rig))
        .catch(() => swapRig(side, createFallbackRig()));
    },
    onModeChange: (mode) => {
      hud.currentMode = mode;
      if (mode === "ONLINE") {
        hud.setOnlineModalVisible(true);
      } else {
        hud.setOnlineModalVisible(false);
        lobby.close();
      }
      swapP2InputForMode(mode);
    },
    onDebugToggle: (enabled) => debugOverlay.setEnabled(enabled),
    onForgeToggle: () => {
      if (curveEditor.visible) curveEditor.close();
      else curveEditor.open(p1.rig, p1.position, p1.facing, 0);
    },
    onCreateRoom: () => lobby.createRoom(),
    onJoinRoom: (code) => lobby.joinRoom(code),
    onLeaveRoom: () => {
      lobby.close();
      onlineRole = null;
      netSource.clear();
    },
  },
  420
);
hud.enableGlobalDragDrop(canvasHost);

let pendingRoundReset = false;
const curveEditor = new CurveEditor(
  stage.scene,
  fightCamera.camera,
  renderer.domElement,
  appEl,
  {
    onCommitSlot: (slot, curve, data) => {
      p1.setForgedMove(slot, forgedMoveToBlueprint(curve, data));
    },
    onPreviewMove: (curve, data) => {
      p1.triggerMove(forgedMoveToBlueprint(curve, data));
    },
    onClose: () => {
      if (pendingRoundReset) {
        pendingRoundReset = false;
        match.resetRound();
      }
    },
  }
);

// Load the rigged 20-clip FBX for both P1 and P2 on boot.
Promise.all([
  loadFBXFromUrl(DEFAULT_FBX_URL),
  loadFBXFromUrl(DEFAULT_FBX_URL, 0xff6666),
])
  .then(([p1Rig, p2Rig]) => {
    swapRig("P1", p1Rig);
    swapRig("P2", p2Rig);
  })
  .catch((err) => console.error("Default FBX load failed, keeping fallback mannequin:", err));

// Mirror F1 key presses (handled inside DebugOverlay) back onto the HUD button state; F2 toggles post-process outlines.
window.addEventListener("keydown", (e) => {
  if (e.code === "F1") setTimeout(() => hud.syncDebugButton(debugOverlay.enabled), 0);
  if (e.code === "F2") {
    e.preventDefault();
    postOutline.enabled = !postOutline.enabled;
  }
  if (e.code === "F3") {
    e.preventDefault();
    if (curveEditor.visible) curveEditor.close();
    else curveEditor.open(p1.rig, p1.position, p1.facing, 0);
  }
});

swapP2InputForMode("VS_AI");

// ---------------------------------------------------------------------------
// Shell UI, CameraDirector & GameplayBridge Integration
// ---------------------------------------------------------------------------

const cameraDirector = new CameraDirector();
let shellPaused = false;

const gameplayBridge = createGameplayBridge({
  loadFighterVRM: async (slot, source) => {
    const side: PlayerSide = slot === "p1" ? "P1" : "P2";
    const tint = side === "P2" ? 0xff6666 : undefined;
    let rig: NormalizedRig;
    let name = "PROCEDURAL MANNEQUIN";

    if (typeof source === "string") {
      if (source === "mannequin") {
        rig = createFallbackRig();
        name = "PROCEDURAL MANNEQUIN";
      } else {
        rig = await loadFBXFromUrl(source, tint);
        name = source.split("/").pop() ?? "FIGHTER";
      }
    } else {
      name = source.name;
      const lower = source.name.toLowerCase();
      rig = lower.endsWith(".fbx")
        ? await loadFBXFromFile(source, tint)
        : await loadVRMFromFile(source);
    }

    await swapRig(side, rig);
    return {
      slot,
      name,
      isVRM: rig.isVRM,
      dna: {
        reach: Math.round(Math.min(100, (rig.segments.upperArmLen + rig.segments.lowerArmLen) * 140)),
        startup: rig.isVRM ? 82 : 76,
        weight: Math.round(Math.min(100, rig.segments.hipHeight * 80)),
      },
    };
  },
  startMatch: (config) => {
    const nextMode: MatchMode =
      config.ruleset.mode === "TRAINING"
        ? "TRAINING"
        : config.p2Control === "LOCAL_2P"
          ? "LOCAL_2P"
          : "VS_AI";
    hud.currentMode = nextMode;
    swapP2InputForMode(nextMode);
    match.resetRound();
    fightCamera.resetKOOrbit();
    shellPaused = false;
  },
  resetMatch: () => {
    match.p1Wins = 0;
    match.p2Wins = 0;
    match.resetRound();
    fightCamera.resetKOOrbit();
    shellPaused = false;
  },
  setPaused: (paused) => {
    shellPaused = paused;
  },
  getMatchStats: () => {
    const winner = match.matchWinner() === "P2" ? "p2" : "p1";
    const winnerFighter = winner === "p1" ? p1 : p2;
    return {
      winner,
      perfect: winnerFighter.hp >= 420,
      p1Rounds: match.p1Wins,
      p2Rounds: match.p2Wins,
      totalDamageP1: Math.max(0, 420 - p2.hp),
      totalDamageP2: Math.max(0, 420 - p1.hp),
      maxComboP1: p2.combo.hits,
      maxComboP2: p1.combo.hits,
      counterHitsP1: 0,
      counterHitsP2: 0,
      forgedLandedP1: 0,
      forgedLandedP2: 0,
      fastestRoundSec: Math.max(1, Math.round(99 - match.roundTime)),
    };
  },
  applyOutlinePreset: (slot, preset, durationSec) => {
    postOutline.triggerPreset(slot, preset, durationSec);
  },
  setOutlineColor: (slot, colorHex) => {
    postOutline.setStyle(slot, { color: colorHex, thickness: 1.25, opacity: 0.9, glow: 0.0 });
  },
  setOutlineEnabled: (enabled) => {
    postOutline.enabled = enabled;
  },
  setDebugHitboxes: (enabled) => {
    debugOverlay.setEnabled(enabled);
    hud.syncDebugButton(enabled);
  },
  openMoveForge: (slot, _loadout, _onSave) => {
    const f = slot === "p1" ? p1 : p2;
    curveEditor.open(f.rig, f.position, f.facing, 0);
  },
});

const uiManager = new UiManager(appEl, appStore);
uiManager.registerScreen("TITLE", new TitleScreen(appStore));
uiManager.registerScreen("MAIN_MENU", new MainMenuScreen(appStore));
uiManager.registerScreen("LOBBY", new LobbyScreen(gameplayBridge));
uiManager.registerScreen("CHAR_SELECT", new CharSelectScreen(gameplayBridge));
uiManager.registerScreen("VS_SPLASH", new VsSplashScreen(gameplayBridge));
uiManager.registerScreen("POST_MATCH", new PostMatchScreen(gameplayBridge));
uiManager.registerPauseOverlay(new PauseAndSettingsOverlay(appStore, gameplayBridge));

const syncShellVisibility = (): void => {
  const s = appStore.getState();
  cameraDirector.setScreen(s.screen);
  hud.root.style.display = s.screen === "IN_MATCH" ? "" : "none";
};
appStore.subscribe(syncShellVisibility);
uiManager.start();
syncShellVisibility();

// ---------------------------------------------------------------------------
// First-gesture audio unlock
// ---------------------------------------------------------------------------

function unlockAudio(): void {
  synthAudio.init();
  window.removeEventListener("keydown", unlockAudio);
  window.removeEventListener("pointerdown", unlockAudio);
}
window.addEventListener("keydown", unlockAudio);
window.addEventListener("pointerdown", unlockAudio);

// ---------------------------------------------------------------------------
// Fixed 60Hz simulation loop + variable-rate render loop
// ---------------------------------------------------------------------------

let accumulator = 0;
let lastTime = performance.now();
let elapsedTime = 0;

function playMatchEvents(): void {
  for (const ev of match.events) {
    switch (ev.type) {
      case "hit": {
        const defender = ev.side === "P1" ? p1 : p2;
        if (ev.isCounterHit) {
          synthAudio.playHitCounter();
          fightCamera.triggerDutchCut();
          fightCamera.triggerCounterFlash();
          postOutline.triggerPreset(ev.side === "P1" ? "p2" : "p1", "counter");
        } else {
          synthAudio.playHitHeavy();
        }
        fightCamera.triggerHitShake(ev.isCounterHit ? 0.25 : 0.12);
        vfx.spawnImpactStar(new THREE.Vector3(defender.position.x, 1.1, 0.1), ev.isCounterHit ? 0xff4d4d : 0xffd34d, ev.isCounterHit ? 1.4 : 1);
        vfx.spawnSparks(new THREE.Vector3(defender.position.x, 1.1, 0.1), -defender.facing, 0xffffff, 12);
        break;
      }
      case "block":
        synthAudio.playBlock();
        break;
      case "romanCancel": {
        const f = ev.side === "P1" ? p1 : p2;
        synthAudio.playRomanCancel();
        vfx.spawnRomanCancelSphere(new THREE.Vector3(f.position.x, 1.0, 0));
        postOutline.triggerPreset(ev.side === "P1" ? "p1" : "p2", "romanCancel");
        break;
      }
      case "burst": {
        const f = ev.side === "P1" ? p1 : p2;
        vfx.spawnBurstRing(new THREE.Vector3(f.position.x, 1.0, 0));
        postOutline.triggerPreset(ev.side === "P1" ? "p1" : "p2", "burst");
        break;
      }
      case "ko": {
        synthAudio.playKO();
        const defender = ev.side === "P1" ? p1 : p2;
        fightCamera.triggerKOOrbit(new THREE.Vector3(defender.position.x, 1.2, 0));
        postOutline.triggerPreset(ev.side === "P1" ? "p1" : "p2", "ko");
        for (const cal of match.callouts) hud.showCallout(cal);
        break;
      }
      case "roundStart":
        fightCamera.resetKOOrbit();
        break;
      case "roundEnd":
        break;
    }
  }
  for (const cal of match.callouts) {
    if (cal.ttl > 1.1) hud.showCallout(cal); // only show once right after creation (ttl starts at 1.2)
  }
  match.events.length = 0;
}

function fixedTick(): void {
  const shellState = appStore.getState();
  if (shellState.screen !== "IN_MATCH" || shellState.pauseOpen || shellPaused) {
    p1.rig.update(FIXED_DT);
    p2.rig.update(FIXED_DT);
    return;
  }

  if (lobby.isConnected) {
    lobby.sendInputMask(packInputs(keyboard, P1_KEYS));
  }
  if (fighterAI) fighterAI.tick(p2, p1);
  p1Input.tick(p1.facing);
  p2Input.tick(p2.facing);

  const roundEnded = match.tick();
  playMatchEvents();

  if (roundEnded) {
    const winner = match.matchWinner();
    if (!winner) {
      pendingRoundReset = true;
      setTimeout(() => {
        if (pendingRoundReset) {
          curveEditor.open(p1.rig, p1.position, p1.facing, 15);
        }
      }, 1200);
    } else {
      const winnerFighter = winner === "P1" ? p1 : p2;
      cameraDirector.setWinnerX(winnerFighter.position.x);
      appStore.setMatchStats(gameplayBridge.getMatchStats());
      setTimeout(() => appStore.setScreen("POST_MATCH"), 1400);
    }
  }

  stage.setCornerPressure(
    p1.position.x < -5.5 ? (-5.5 - p1.position.x) / 2.5 : 0,
    p2.position.x > 5.5 ? (p2.position.x - 5.5) / 2.5 : 0
  );
}

function updateLimbSmears(): void {
  for (const [side, f] of [["P1", p1], ["P2", p2]] as const) {
    const chain = f.getActiveHitboxChain();
    const activeKeys = new Set<string>();
    if (chain && chain !== "projectile" && f.currentMove) {
      const btn = f.currentMove.id.replace(/^[52j.]*/, "") as "P" | "K" | "S" | "HS" | "D";
      const handBone = chain === "leftArm" || chain === "leftLeg" ? "leftHand" : "rightHand";
      const footBone = chain === "leftLeg" ? "leftFoot" : "rightFoot";
      const boneName = chain.includes("Leg") ? footBone : handBone;
      const bone = f.rig.getBone(boneName as "leftHand");
      if (bone) {
        const worldPos = new THREE.Vector3();
        bone.node.getWorldPosition(worldPos);
        const key = `${side}_${chain}`;
        vfx.updateLimbSmear(key, worldPos, ["P", "K", "S", "HS", "D"].includes(btn) ? btn : "P");
        activeKeys.add(key);
      }
    }
    vfx.decaySmears(activeKeys);
  }
}

function render(dt: number): void {
  elapsedTime += dt;
  curveEditor.update(dt);
  updateStage(stage, elapsedTime);
  if (!cameraDirector.update(fightCamera.camera, dt)) {
    fightCamera.update(p1.position.x, p2.position.x, p1.position.y, p2.position.y, dt);
  }
  updateLimbSmears();
  vfx.update();

  const activeHitboxes: CapsuleSegment[] = [];
  for (const f of [p1, p2]) {
    const chain = f.getActiveHitboxChain();
    if (chain && f.currentMove) {
      const seg: CapsuleSegment = { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0 };
      if (computeHitboxForChain(f.rig, chain, f.currentMove.hitboxRadius, seg)) {
        activeHitboxes.push(seg);
      }
    }
  }

  debugOverlay.updateCapsules(
    [...Object.values(p1.hurtboxes), ...Object.values(p2.hurtboxes)],
    activeHitboxes,
    []
  );

  const hudState: HudState = {
    p1Hp: p1.hp,
    p2Hp: p2.hp,
    maxHp: 420,
    p1Tension: p1.tension,
    p2Tension: p2.tension,
    p1Burst: p1.burst,
    p2Burst: p2.burst,
    p1Wins: match.p1Wins,
    p2Wins: match.p2Wins,
    roundTime: match.roundTime,
    comboHits: Math.max(p1.combo.hits, p2.combo.hits),
    comboDamage: 0,
    mode: match.mode,
  };
  hud.update(hudState, dt);

  debugOverlay.updateFrameStrip({
    p1State: p1.state,
    p2State: p2.state,
    activeFrame: p1.moveFrame || p2.moveFrame,
    startup: p1.currentMove?.startup ?? 0,
    active: p1.currentMove?.active ?? 0,
    recovery: p1.currentMove?.recovery ?? 0,
    advantage: null,
  });

  if (p1.state === "ATTACK_STARTUP" && p1.moveFrame === 1 && (p1.currentMove?.id === "5D" || p1.currentMove?.id === "j.D")) {
    postOutline.triggerPreset("p1", "dust");
  }
  if (p2.state === "ATTACK_STARTUP" && p2.moveFrame === 1 && (p2.currentMove?.id === "5D" || p2.currentMove?.id === "j.D")) {
    postOutline.triggerPreset("p2", "dust");
  }

  postOutline.update(dt);
  postOutline.render(stage.scene, fightCamera.camera);
}

function loop(now: number): void {
  requestAnimationFrame(loop);
  const rawDt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  accumulator += rawDt;
  let ticks = 0;
  while (accumulator >= FIXED_DT && ticks < 8) {
    fixedTick();
    accumulator -= FIXED_DT;
    ticks++;
  }

  render(rawDt);
}

requestAnimationFrame(loop);
