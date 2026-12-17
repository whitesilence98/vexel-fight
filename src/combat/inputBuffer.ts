// src/combat/inputBuffer.ts
// 8-frame ring buffer of directional numpad notation + button edges, raw
// keyboard handler, and a motion-input parser (QCF/DP/dash/backdash).

import type { ButtonName, InputFrame, MotionInput, NumpadDir, PlayerSide } from "../core/types.ts";

const BUFFER_SIZE = 8;

export interface KeyMap {
  up: string;
  down: string;
  left: string;
  right: string;
  P: string;
  K: string;
  S: string;
  HS: string;
  D: string;
  RC: string;
  BURST: string;
  FORGE: string;
}

export const P1_KEYS: KeyMap = {
  up: "KeyW",
  down: "KeyS",
  left: "KeyA",
  right: "KeyD",
  P: "KeyU",
  K: "KeyI",
  S: "KeyO",
  HS: "KeyJ",
  D: "KeyK",
  RC: "KeyL",
  BURST: "Space",
  FORGE: "KeyH",
};

export const P2_KEYS: KeyMap = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  P: "Numpad4",
  K: "Numpad5",
  S: "Numpad6",
  HS: "Numpad1",
  D: "Numpad2",
  RC: "Numpad3",
  BURST: "Numpad0",
  FORGE: "Numpad7",
};

const ALL_BUTTONS: ButtonName[] = ["P", "K", "S", "HS", "D", "RC", "BURST", "FORGE"];

/** Converts held up/down/left/right booleans (world space) into a facing-normalized numpad digit. */
function toNumpadDir(up: boolean, down: boolean, left: boolean, right: boolean, facing: 1 | -1): NumpadDir {
  // World-space horizontal: left=true means pressing world-left.
  // Facing-normalized "forward" is `facing` direction; convert to local fwd/back.
  let horiz = 0; // -1 back, 0 neutral, +1 forward (facing-relative)
  if (left && !right) horiz = facing === 1 ? -1 : 1;
  else if (right && !left) horiz = facing === 1 ? 1 : -1;

  let vert = 0; // -1 down, 0 mid, +1 up
  if (down && !up) vert = -1;
  else if (up && !down) vert = 1;

  // Numpad layout: 7 8 9 / 4 5 6 / 1 2 3  (back-up, up, fwd-up / back, neutral, fwd / back-down, down, fwd-down)
  const row = vert === 1 ? 0 : vert === -1 ? 2 : 1;
  const col = horiz === -1 ? 0 : horiz === 1 ? 2 : 1;
  const table: NumpadDir[][] = [
    [7, 8, 9],
    [4, 5, 6],
    [1, 2, 3],
  ];
  return table[row]![col]!;
}

/** Minimal interface both real keyboard input and the AI's virtual input source satisfy. */
export interface InputSource {
  isDown(code: string): boolean;
}

export class KeyboardSource implements InputSource {
  private held = new Set<string>();

  constructor() {
    window.addEventListener("keydown", (e) => this.held.add(e.code));
    window.addEventListener("keyup", (e) => this.held.delete(e.code));
    window.addEventListener("blur", () => this.held.clear());
  }

  isDown(code: string): boolean {
    return this.held.has(code);
  }
}

export class InputBuffer {
  private readonly frames: InputFrame[] = [];
  private prevPressed = new Set<ButtonName>();
  readonly side: PlayerSide;
  private readonly keys: KeyMap;
  private readonly source: InputSource;

  constructor(side: PlayerSide, keys: KeyMap, source: InputSource) {
    this.side = side;
    this.keys = keys;
    this.source = source;
  }

  /** Call once per fixed 60Hz tick. `facing` normalizes direction to facing-relative numpad notation. */
  tick(facing: 1 | -1): void {
    const k = this.keys;
    const dir = toNumpadDir(
      this.source.isDown(k.up),
      this.source.isDown(k.down),
      this.source.isDown(k.left),
      this.source.isDown(k.right),
      facing
    );

    const pressed = new Set<ButtonName>();
    for (const btn of ALL_BUTTONS) {
      if (this.source.isDown(this.keys[btn])) pressed.add(btn);
    }
    const justPressed = new Set<ButtonName>();
    for (const btn of pressed) {
      if (!this.prevPressed.has(btn)) justPressed.add(btn);
    }
    this.prevPressed = pressed;

    this.frames.push({ dir, pressed, justPressed });
    if (this.frames.length > BUFFER_SIZE) this.frames.shift();
  }

  get current(): InputFrame | undefined {
    return this.frames[this.frames.length - 1];
  }

  justPressed(btn: ButtonName): boolean {
    return this.current?.justPressed.has(btn) ?? false;
  }

  isHeld(btn: ButtonName): boolean {
    return this.current?.pressed.has(btn) ?? false;
  }

  /** Scans the ring buffer (oldest->newest) for a motion input ending at the most recent frame. */
  parseMotion(): MotionInput {
    const dirs = this.frames.map((f) => f.dir);
    if (matchesSequence(dirs, [2, 3, 6])) return "236";
    if (matchesSequence(dirs, [6, 2, 3])) return "623";
    if (matchesRepeat(dirs, 6)) return "66";
    if (matchesRepeat(dirs, 4)) return "44";
    return "none";
  }
}

/** True if `sequence` appears as a (possibly non-contiguous, order-preserved) subsequence ending near the buffer tail. */
function matchesSequence(dirs: NumpadDir[], sequence: NumpadDir[]): boolean {
  let seqIdx = 0;
  for (const d of dirs) {
    if (d === sequence[seqIdx]) {
      seqIdx++;
      if (seqIdx === sequence.length) return true;
    }
  }
  return false;
}

/** True if `dir` appears, then neutral/other, then `dir` again within a short window (double-tap dash). */
function matchesRepeat(dirs: NumpadDir[], dir: NumpadDir): boolean {
  const idxs: number[] = [];
  dirs.forEach((d, i) => {
    if (d === dir) idxs.push(i);
  });
  if (idxs.length < 2) return false;
  const last = idxs[idxs.length - 1]!;
  const prev = idxs[idxs.length - 2]!;
  return last - prev <= 6 && last === dirs.length - 1;
}
