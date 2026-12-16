// src/net/webrtcLobby.ts
// P2P WebRTC DataChannel lobby with invite-code signaling (/api/signal/*)
// and NetworkInputSource implementing InputSource for remote player control.

import type { InputSource, KeyMap } from "../combat/inputBuffer.ts";

export const NET_KEYS: KeyMap = {
  up: "NET_UP",
  down: "NET_DOWN",
  left: "NET_LEFT",
  right: "NET_RIGHT",
  P: "NET_P",
  K: "NET_K",
  S: "NET_S",
  HS: "NET_HS",
  D: "NET_D",
  RC: "NET_RC",
  BURST: "NET_BURST",
};

const BIT_ORDER: (keyof KeyMap)[] = [
  "up",
  "down",
  "left",
  "right",
  "P",
  "K",
  "S",
  "HS",
  "D",
  "RC",
  "BURST",
];

/** Packs a local InputSource + KeyMap into an 11-bit integer for low-latency P2P transport. */
export function packInputs(source: InputSource, keys: KeyMap): number {
  let mask = 0;
  for (let i = 0; i < BIT_ORDER.length; i++) {
    if (source.isDown(keys[BIT_ORDER[i]!])) mask |= 1 << i;
  }
  return mask;
}

/** Remote input source driven by incoming WebRTC DataChannel bitmasks. */
export class NetworkInputSource implements InputSource {
  private mask = 0;

  setMask(mask: number): void {
    this.mask = mask;
  }

  clear(): void {
    this.mask = 0;
  }

  isDown(code: string): boolean {
    for (let i = 0; i < BIT_ORDER.length; i++) {
      if (NET_KEYS[BIT_ORDER[i]!] === code) {
        return (this.mask & (1 << i)) !== 0;
      }
    }
    return false;
  }
}

export type LobbyRole = "host" | "guest";

export interface LobbyCallbacks {
  onStatus: (status: string) => void;
  onConnected: (role: LobbyRole) => void;
  onDisconnected: () => void;
  onRemoteMask: (mask: number) => void;
}

interface SignalPayload {
  code: string;
  from: LobbyRole;
  type: "offer" | "answer" | "ice";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "VX-";
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]!;
  }
  return out;
}

export class WebRTCLobby {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private sse: EventSource | null = null;
  private code = "";
  private role: LobbyRole = "host";
  private lastSentMask = -1;
  private readonly callbacks: LobbyCallbacks;

  constructor(callbacks: LobbyCallbacks) {
    this.callbacks = callbacks;
  }

  get isConnected(): boolean {
    return this.dc?.readyState === "open";
  }

  get currentRole(): LobbyRole {
    return this.role;
  }

  private async postSignal(payload: SignalPayload): Promise<void> {
    await fetch("/api/signal/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  private wireDataChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => {
      this.callbacks.onStatus(`Connected as ${this.role.toUpperCase()} (${this.code})`);
      this.callbacks.onConnected(this.role);
    };
    dc.onclose = () => {
      this.callbacks.onStatus("Disconnected");
      this.callbacks.onDisconnected();
    };
    dc.onmessage = (ev) => {
      const mask = Number(ev.data);
      if (!Number.isNaN(mask)) this.callbacks.onRemoteMask(mask);
    };
  }

  private setupPeer(role: LobbyRole, code: string): RTCPeerConnection {
    this.close();
    this.role = role;
    this.code = code.trim().toUpperCase();

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void this.postSignal({
          code: this.code,
          from: this.role,
          type: "ice",
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.callbacks.onStatus(`Connection ${pc.connectionState}`);
        this.callbacks.onDisconnected();
      }
    };

    const sse = new EventSource(
      `/api/signal/events?code=${encodeURIComponent(this.code)}&role=${this.role}`
    );
    this.sse = sse;
    sse.onmessage = async (ev) => {
      try {
        const msg = JSON.parse(ev.data) as SignalPayload;
        if (msg.type === "offer" && msg.sdp && this.role === "guest") {
          await pc.setRemoteDescription(msg.sdp);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await this.postSignal({ code: this.code, from: "guest", type: "answer", sdp: answer });
          this.callbacks.onStatus("Answer sent, opening P2P channel...");
        } else if (msg.type === "answer" && msg.sdp && this.role === "host") {
          await pc.setRemoteDescription(msg.sdp);
          this.callbacks.onStatus("Peer joined, opening P2P channel...");
        } else if (msg.type === "ice" && msg.candidate) {
          await pc.addIceCandidate(msg.candidate);
        }
      } catch (err) {
        console.error("WebRTC signal error:", err);
      }
    };

    return pc;
  }

  async createRoom(): Promise<string> {
    const code = generateInviteCode();
    const pc = this.setupPeer("host", code);
    const dc = pc.createDataChannel("vexel-inputs", { ordered: false, maxRetransmits: 0 });
    this.wireDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.postSignal({ code, from: "host", type: "offer", sdp: offer });
    this.callbacks.onStatus(`Room ${code} ready — waiting for opponent...`);
    return code;
  }

  async joinRoom(rawCode: string): Promise<void> {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    const pc = this.setupPeer("guest", code);
    pc.ondatachannel = (ev) => this.wireDataChannel(ev.channel);
    this.callbacks.onStatus(`Joining ${code}...`);
  }

  sendInputMask(mask: number): void {
    if (!this.dc || this.dc.readyState !== "open") return;
    if (mask === this.lastSentMask) return;
    this.lastSentMask = mask;
    this.dc.send(String(mask));
  }

  close(): void {
    this.lastSentMask = -1;
    this.dc?.close();
    this.dc = null;
    this.pc?.close();
    this.pc = null;
    this.sse?.close();
    this.sse = null;
  }
}
