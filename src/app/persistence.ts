// src/app/persistence.ts
// Versioned, try/catch-guarded localStorage store + Base64 Dojo Scroll URL codec.

import { P1_KEYS, P2_KEYS } from "../combat/inputBuffer.ts";
import type {
  DojoScroll,
  ForgedCurve,
  KeybindConfig,
  LobbyTransport,
  MoveForgeLoadout,
  SystemSettings,
} from "./types.ts";

const STORAGE_VERSION = 1;
const KEY_SETTINGS = `vrm_strive_v${STORAGE_VERSION}_settings`;
const KEY_KEYBINDS = `vrm_strive_v${STORAGE_VERSION}_keybinds`;
const KEY_LOADOUTS = `vrm_strive_v${STORAGE_VERSION}_loadouts`;
const KEY_SCROLLS = `vrm_strive_v${STORAGE_VERSION}_scrolls`;

export const DEFAULT_SETTINGS: SystemSettings = {
  masterVolume: 0.7,
  uiVolume: 0.6,
  postOutlineEnabled: true,
  dprCap: 1.5,
  debugHitboxes: false,
  reducedCameraShake: false,
};

export const DEFAULT_KEYBINDS: KeybindConfig = {
  p1: { ...P1_KEYS },
  p2: { ...P2_KEYS },
};

function defaultCurves(prefix: string): ForgedCurve[] {
  return [
    {
      slot: "236S",
      name: `${prefix} WAVE`,
      points: [
        { x: 0.05, y: 0.65 },
        { x: 0.4, y: 0.35 },
        { x: 0.95, y: 0.5 },
      ],
      startup: 14,
      active: 6,
      recovery: 16,
      onBlock: -2,
    },
    {
      slot: "623HS",
      name: `${prefix} RISER`,
      points: [
        { x: 0.1, y: 0.85 },
        { x: 0.45, y: 0.45 },
        { x: 0.7, y: 0.1 },
      ],
      startup: 5,
      active: 10,
      recovery: 26,
      onBlock: -14,
    },
    {
      slot: "214K",
      name: `${prefix} REAP`,
      points: [
        { x: 0.1, y: 0.25 },
        { x: 0.55, y: 0.75 },
        { x: 0.9, y: 0.75 },
      ],
      startup: 11,
      active: 4,
      recovery: 14,
      onBlock: -4,
    },
    {
      slot: "236D",
      name: `${prefix} BREAKER`,
      points: [
        { x: 0.15, y: 0.15 },
        { x: 0.6, y: 0.3 },
        { x: 0.9, y: 0.85 },
      ],
      startup: 19,
      active: 6,
      recovery: 20,
      onBlock: 2,
    },
  ];
}

export const DEFAULT_LOADOUTS: MoveForgeLoadout[] = [
  { id: "rush-alpha", name: "SOLAR RUSH", archetype: "rushdown", curves: defaultCurves("SOLAR") },
  { id: "heavy-iron", name: "IRON CLEAVER", archetype: "heavy", curves: defaultCurves("IRON") },
  { id: "all-vanguard", name: "VANGUARD ZERO", archetype: "allrounder", curves: defaultCurves("ZERO") },
];

export const BUILTIN_RIVAL_SCROLLS: DojoScroll[] = [
  {
    id: "rival-kuro",
    playerName: "KURO // BLITZ",
    archetype: "rushdown",
    auraColor: "#fb7185",
    loadout: DEFAULT_LOADOUTS[0]!,
  },
  {
    id: "rival-titan",
    playerName: "AEGIS // HEAVY",
    archetype: "heavy",
    auraColor: "#ff8c00",
    loadout: DEFAULT_LOADOUTS[1]!,
  },
  {
    id: "rival-echo",
    playerName: "ECHO // ZERO",
    archetype: "allrounder",
    auraColor: "#a855f7",
    loadout: DEFAULT_LOADOUTS[2]!,
  },
];

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / private-mode storage errors.
  }
}

export function loadSettings(): SystemSettings {
  return { ...DEFAULT_SETTINGS, ...safeRead<Partial<SystemSettings>>(KEY_SETTINGS, {}) };
}

export function saveSettings(settings: SystemSettings): void {
  safeWrite(KEY_SETTINGS, settings);
}

export function loadKeybinds(): KeybindConfig {
  const stored = safeRead<Partial<KeybindConfig>>(KEY_KEYBINDS, {});
  return {
    p1: { ...DEFAULT_KEYBINDS.p1, ...(stored.p1 ?? {}) },
    p2: { ...DEFAULT_KEYBINDS.p2, ...(stored.p2 ?? {}) },
  };
}

export function saveKeybinds(keybinds: KeybindConfig): void {
  safeWrite(KEY_KEYBINDS, keybinds);
}

export function loadSavedLoadouts(): MoveForgeLoadout[] {
  const stored = safeRead<MoveForgeLoadout[] | null>(KEY_LOADOUTS, null);
  return stored && stored.length > 0 ? stored : DEFAULT_LOADOUTS.map((l) => ({ ...l }));
}

export function saveLoadouts(loadouts: MoveForgeLoadout[]): void {
  safeWrite(KEY_LOADOUTS, loadouts);
}

export function loadImportedScrolls(): DojoScroll[] {
  return safeRead<DojoScroll[]>(KEY_SCROLLS, []);
}

export function saveImportedScrolls(scrolls: DojoScroll[]): void {
  safeWrite(KEY_SCROLLS, scrolls);
}

// ---------------------------------------------------------------------------
// Dojo Scroll Base64 URL Codec & LocalAsyncTransport
// ---------------------------------------------------------------------------

export function encodeDojoScroll(scroll: DojoScroll): string {
  const payload = {
    v: STORAGE_VERSION,
    n: scroll.playerName,
    a: scroll.archetype,
    c: scroll.auraColor,
    l: scroll.loadout,
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeDojoScroll(rawInput: string): DojoScroll | null {
  try {
    let token = rawInput.trim();
    if (token.includes("challenger=")) {
      const url = new URL(token.startsWith("http") ? token : `http://local/?${token}`);
      token = url.searchParams.get("challenger") ?? "";
    }
    if (!token) return null;
    const b64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      n?: string;
      a?: DojoScroll["archetype"];
      c?: string;
      l?: MoveForgeLoadout;
    };
    if (!parsed.n || !parsed.a || !parsed.l) return null;
    return {
      id: `scroll-${Date.now()}`,
      playerName: parsed.n,
      archetype: parsed.a,
      auraColor: parsed.c ?? "#fb7185",
      loadout: parsed.l,
      encoded: token,
    };
  } catch {
    return null;
  }
}

export function buildDojoScrollUrl(scroll: DojoScroll): string {
  const token = encodeDojoScroll(scroll);
  const url = new URL(window.location.href);
  url.searchParams.set("challenger", token);
  return url.toString();
}

export function detectChallengerFromUrl(): DojoScroll | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("challenger");
    return raw ? decodeDojoScroll(raw) : null;
  } catch {
    return null;
  }
}

export class LocalAsyncTransport implements LobbyTransport {
  readonly kind = "local-async" as const;

  encodeScroll(scroll: DojoScroll): string {
    return encodeDojoScroll(scroll);
  }

  decodeScroll(input: string): DojoScroll | null {
    return decodeDojoScroll(input);
  }

  listBuiltInRivals(): DojoScroll[] {
    return BUILTIN_RIVAL_SCROLLS;
  }
}
