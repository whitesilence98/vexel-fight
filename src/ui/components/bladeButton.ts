// src/ui/components/bladeButton.ts
// Reusable architectural UI primitives: BladeButton, StatBar, MiniCurveSVG, Toast.

import type { ForgedCurve } from "../../app/types.ts";

export interface BladeButtonOptions {
  label: string;
  sublabel?: string;
  accent?: "gold" | "p1" | "p2";
  onClick?: () => void;
}

export function createBladeButton(opts: BladeButtonOptions): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "blade-btn";
  if (opts.accent === "p1") btn.classList.add("accent-p1");
  if (opts.accent === "p2") btn.classList.add("accent-p2");

  const labelEl = document.createElement("span");
  labelEl.textContent = opts.label;
  btn.appendChild(labelEl);

  if (opts.sublabel) {
    const sub = document.createElement("span");
    sub.className = "blade-sub";
    sub.textContent = opts.sublabel;
    btn.appendChild(sub);
  }

  if (opts.onClick) {
    btn.addEventListener("click", opts.onClick);
  }
  return btn;
}

export interface StatBarHandle {
  el: HTMLDivElement;
  setValue(value: number): void;
}

export function createStatBar(label: string, value: number, accentCss = "var(--accent-gold)"): StatBarHandle {
  const el = document.createElement("div");
  el.className = "tac-stat-row";

  const head = document.createElement("div");
  head.className = "tac-stat-head";

  const lbl = document.createElement("span");
  lbl.className = "tac-micro-label";
  lbl.textContent = label;

  const num = document.createElement("span");
  num.className = "tac-tabular";
  num.style.fontSize = "11px";
  num.textContent = String(Math.round(value));

  head.appendChild(lbl);
  head.appendChild(num);

  const track = document.createElement("div");
  track.className = "tac-stat-track";

  const fill = document.createElement("div");
  fill.className = "tac-stat-fill";
  fill.style.background = accentCss;
  fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
  track.appendChild(fill);

  el.appendChild(head);
  el.appendChild(track);

  return {
    el,
    setValue(next: number) {
      const clamped = Math.max(0, Math.min(100, next));
      num.textContent = String(Math.round(clamped));
      fill.style.width = `${clamped}%`;
    },
  };
}

/** Renders a crisp mini SVG curve thumbnail for Move Forge specials. */
export function createMiniCurveSvg(
  curve: ForgedCurve,
  strokeColor = "#ff8c00",
  width = 72,
  height = 28
): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.style.display = "block";

  const border = document.createElementNS(ns, "rect");
  border.setAttribute("x", "0.5");
  border.setAttribute("y", "0.5");
  border.setAttribute("width", String(width - 1));
  border.setAttribute("height", String(height - 1));
  border.setAttribute("fill", "rgba(10,12,16,0.7)");
  border.setAttribute("stroke", "rgba(255,255,255,0.16)");
  svg.appendChild(border);

  if (curve.points.length >= 2) {
    const poly = document.createElementNS(ns, "polyline");
    const pts = curve.points
      .map((p) => `${(p.x * (width - 8) + 4).toFixed(1)},${((1 - p.y) * (height - 8) + 4).toFixed(1)}`)
      .join(" ");
    poly.setAttribute("points", pts);
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", strokeColor);
    poly.setAttribute("stroke-width", "1.75");
    svg.appendChild(poly);
  }

  return svg;
}

let toastHost: HTMLDivElement | null = null;

export function showToast(message: string, durationMs = 2200): void {
  if (!toastHost) {
    toastHost = document.createElement("div");
    toastHost.className = "tac-toast-host";
    document.body.appendChild(toastHost);
  }
  const el = document.createElement("div");
  el.className = "tac-toast";
  el.textContent = message;
  toastHost.appendChild(el);

  window.setTimeout(() => {
    el.classList.add("is-hiding");
    window.setTimeout(() => el.remove(), 180);
  }, durationMs);
}
