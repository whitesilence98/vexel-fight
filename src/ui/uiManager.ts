// src/ui/uiManager.ts
// Screen mount/unmount orchestrator & global shortcut router (Esc pause, F1/F2).

import type { AppScreen, AppState, ScreenController } from "../app/types.ts";
import type { AppStore } from "../app/appStore.ts";
import { uiAudio } from "../app/uiAudio.ts";

export class UiManager {
  readonly root: HTMLDivElement;
  private readonly screenHost: HTMLDivElement;
  private readonly overlayHost: HTMLDivElement;
  private readonly screens = new Map<AppScreen, ScreenController>();
  private pauseController: ScreenController | null = null;
  private activeScreen: AppScreen | null = null;
  private pauseMounted = false;
  private unsubscribe: (() => void) | null = null;

  constructor(parent: HTMLElement, private readonly store: AppStore) {
    this.root = document.createElement("div");
    this.root.className = "shell-root";

    this.screenHost = document.createElement("div");
    this.screenHost.className = "shell-screen";

    this.overlayHost = document.createElement("div");
    this.overlayHost.className = "shell-screen";

    this.root.appendChild(this.screenHost);
    this.root.appendChild(this.overlayHost);
    parent.appendChild(this.root);
  }

  registerScreen(screen: AppScreen, controller: ScreenController): void {
    this.screens.set(screen, controller);
  }

  registerPauseOverlay(controller: ScreenController): void {
    this.pauseController = controller;
  }

  start(): void {
    this.unsubscribe = this.store.subscribe((state) => this.sync(state));
    window.addEventListener("keydown", this.handleGlobalKey);
    this.sync(this.store.getState());
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    window.removeEventListener("keydown", this.handleGlobalKey);
    if (this.activeScreen) {
      this.screens.get(this.activeScreen)?.unmount();
      this.activeScreen = null;
    }
    if (this.pauseMounted) {
      this.pauseController?.unmount();
      this.pauseMounted = false;
    }
    this.root.remove();
  }

  private sync(state: AppState): void {
    if (state.screen !== this.activeScreen) {
      if (this.activeScreen) {
        this.screens.get(this.activeScreen)?.unmount();
      }
      this.screenHost.innerHTML = "";
      this.activeScreen = state.screen;
      const next = this.screens.get(state.screen);
      if (next) {
        next.mount(this.screenHost);
        next.onStateChange?.(state);
      }
    } else if (this.activeScreen) {
      this.screens.get(this.activeScreen)?.onStateChange?.(state);
    }

    if (state.pauseOpen && !this.pauseMounted && this.pauseController) {
      this.overlayHost.innerHTML = "";
      this.pauseController.mount(this.overlayHost);
      this.pauseController.onStateChange?.(state);
      this.pauseMounted = true;
    } else if (!state.pauseOpen && this.pauseMounted && this.pauseController) {
      this.pauseController.unmount();
      this.overlayHost.innerHTML = "";
      this.pauseMounted = false;
    } else if (state.pauseOpen && this.pauseMounted && this.pauseController) {
      this.pauseController.onStateChange?.(state);
    }
  }

  private readonly handleGlobalKey = (e: KeyboardEvent): void => {
    const state = this.store.getState();
    if (e.code === "Escape" && state.screen === "IN_MATCH") {
      e.preventDefault();
      if (state.pauseOpen) {
        uiAudio.playCancel();
        this.store.closePause();
      } else {
        uiAudio.playConfirm();
        this.store.openPause("PAUSE", false);
      }
    }
  };
}
