// src/ui/components/focusNav.ts
// Unified dual-input focus manager: Keyboard (WASD / Arrows / Enter / U / Esc / Q / E)
// + Mouse (hover syncs focus index, click confirms) with identical visual state.

import { uiAudio } from "../../app/uiAudio.ts";

export interface FocusNavOptions {
  items: HTMLElement[];
  orientation?: "vertical" | "horizontal";
  initialIndex?: number;
  onFocusChange?: (index: number, el: HTMLElement) => void;
  onConfirm?: (index: number, el: HTMLElement) => void;
  onBack?: () => void;
  onTabDelta?: (delta: -1 | 1) => void;
}

export class FocusNav {
  private items: HTMLElement[];
  private readonly orientation: "vertical" | "horizontal";
  private index = 0;
  private readonly onFocusChange?: (index: number, el: HTMLElement) => void;
  private readonly onConfirm?: (index: number, el: HTMLElement) => void;
  private readonly onBack?: () => void;
  private readonly onTabDelta?: (delta: -1 | 1) => void;
  private readonly mouseHandlers: { el: HTMLElement; enter: () => void }[] = [];
  private active = false;

  constructor(opts: FocusNavOptions) {
    this.items = opts.items;
    this.orientation = opts.orientation ?? "vertical";
    this.index = Math.max(0, Math.min(opts.initialIndex ?? 0, Math.max(0, opts.items.length - 1)));
    this.onFocusChange = opts.onFocusChange;
    this.onConfirm = opts.onConfirm;
    this.onBack = opts.onBack;
    this.onTabDelta = opts.onTabDelta;
  }

  attach(): void {
    if (this.active) return;
    this.active = true;
    window.addEventListener("keydown", this.handleKeyDown);
    this.bindMouse();
    this.applyFocus(this.index, false);
  }

  detach(): void {
    if (!this.active) return;
    this.active = false;
    window.removeEventListener("keydown", this.handleKeyDown);
    this.unbindMouse();
    for (const el of this.items) el.classList.remove("is-focused");
  }

  setItems(items: HTMLElement[], preserveIndex = true): void {
    this.unbindMouse();
    for (const el of this.items) el.classList.remove("is-focused");
    this.items = items;
    if (!preserveIndex || this.index >= items.length) {
      this.index = 0;
    }
    if (this.active) {
      this.bindMouse();
      this.applyFocus(this.index, false);
    }
  }

  getIndex(): number {
    return this.index;
  }

  focus(index: number, playSound = true): void {
    if (this.items.length === 0) return;
    const wrapped = ((index % this.items.length) + this.items.length) % this.items.length;
    this.applyFocus(wrapped, playSound);
  }

  private applyFocus(nextIndex: number, playSound: boolean): void {
    if (this.items.length === 0) return;
    const changed = nextIndex !== this.index;
    this.index = nextIndex;
    for (let i = 0; i < this.items.length; i++) {
      this.items[i]!.classList.toggle("is-focused", i === this.index);
    }
    if (changed && playSound) uiAudio.playHover();
    const el = this.items[this.index];
    if (el) this.onFocusChange?.(this.index, el);
  }

  private bindMouse(): void {
    this.mouseHandlers.length = 0;
    for (let i = 0; i < this.items.length; i++) {
      const el = this.items[i]!;
      const idx = i;
      const enter = () => this.applyFocus(idx, true);
      el.addEventListener("mouseenter", enter);
      this.mouseHandlers.push({ el, enter });
    }
  }

  private unbindMouse(): void {
    for (const h of this.mouseHandlers) {
      h.el.removeEventListener("mouseenter", h.enter);
    }
    this.mouseHandlers.length = 0;
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const prevKey =
      this.orientation === "vertical"
        ? e.code === "ArrowUp" || e.code === "KeyW"
        : e.code === "ArrowLeft" || e.code === "KeyA";
    const nextKey =
      this.orientation === "vertical"
        ? e.code === "ArrowDown" || e.code === "KeyS"
        : e.code === "ArrowRight" || e.code === "KeyD";

    if (prevKey) {
      e.preventDefault();
      this.focus(this.index - 1, true);
      return;
    }
    if (nextKey) {
      e.preventDefault();
      this.focus(this.index + 1, true);
      return;
    }
    if (e.code === "Enter" || e.code === "KeyU") {
      e.preventDefault();
      const el = this.items[this.index];
      if (!el) return;
      uiAudio.playConfirm();
      if (this.onConfirm) this.onConfirm(this.index, el);
      else el.click();
      return;
    }
    if (e.code === "Escape" || e.code === "Backspace") {
      if (this.onBack) {
        e.preventDefault();
        uiAudio.playCancel();
        this.onBack();
      }
      return;
    }
    if (e.code === "KeyQ" && this.onTabDelta) {
      e.preventDefault();
      uiAudio.playHover();
      this.onTabDelta(-1);
      return;
    }
    if (e.code === "KeyE" && this.onTabDelta) {
      e.preventDefault();
      uiAudio.playHover();
      this.onTabDelta(1);
    }
  };
}
