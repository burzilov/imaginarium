import type { ClientState, Phase } from "./types";

export type SoundCue =
  | "join"
  | "association"
  | "card"
  | "voting"
  | "vote"
  | "reveal"
  | "winner"
  | "unlock";

const STORAGE_KEY = "imaginarium_board_sound";

const PHASE_ORDER: Record<Phase, number> = {
  lobby: 0,
  storyteller_pick: 1,
  players_pick: 2,
  voting: 3,
  reveal: 4,
  game_over: 5,
};

function readyCount(state: ClientState): number {
  return (state.players ?? []).filter((p) => p.ready && p.id !== state.storytellerId).length;
}

export function detectSoundCue(prev: ClientState | null, next: ClientState): SoundCue | null {
  if (!prev || prev.roomCode !== next.roomCode) return null;

  if (prev.phase === "lobby" && next.phase === "lobby") {
    return (next.players?.length ?? 0) > (prev.players?.length ?? 0) ? "join" : null;
  }
  if (next.phase === "lobby" || prev.phase === "game_over") return null;

  if (next.phase === prev.phase && next.roundNumber === prev.roundNumber) {
    if (next.phase === "players_pick" && readyCount(next) > readyCount(prev)) return "card";
    if (next.phase === "voting" && readyCount(next) > readyCount(prev)) return "vote";
    return null;
  }

  const forward =
    next.roundNumber > prev.roundNumber ||
    (next.roundNumber === prev.roundNumber && PHASE_ORDER[next.phase] > PHASE_ORDER[prev.phase]);
  if (!forward) return null;

  switch (next.phase) {
    case "players_pick":
      return "association";
    case "voting":
      return "voting";
    case "reveal":
      return "reveal";
    case "game_over":
      return "winner";
    default:
      return null;
  }
}

interface Note {
  freq: number;
  at?: number;
  duration: number;
  volume: number;
  attack?: number;
  type?: OscillatorType;
  endFreq?: number;
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function chime(n: number, at: number, duration = 0.9, volume = 0.075): Note[] {
  return [
    { freq: midi(n), at, duration, volume, attack: 0.018, type: "sine" },
    { freq: midi(n), at, duration: duration * 0.65, volume: volume * 0.28, attack: 0.025, type: "triangle" },
  ];
}

const CUES: Record<SoundCue, Note[]> = {
  join: [
    { freq: 392, endFreq: 523.25, duration: 0.24, volume: 0.09, attack: 0.015 },
    ...chime(79, 0.09, 0.65, 0.055),
  ],
  association: [...chime(72, 0, 0.75), ...chime(79, 0.16, 1.0)],
  card: [
    { freq: 230, endFreq: 135, duration: 0.18, volume: 0.12, attack: 0.008 },
    { freq: 410, endFreq: 310, duration: 0.1, volume: 0.025, attack: 0.008, type: "triangle" },
  ],
  voting: [...chime(65, 0), ...chime(69, 0.13), ...chime(72, 0.26, 1.1)],
  vote: [
    { freq: midi(84), duration: 0.13, volume: 0.035, attack: 0.008 },
    { freq: midi(88), duration: 0.09, volume: 0.012, attack: 0.01 },
  ],
  reveal: [
    ...chime(53, 0, 1.8, 0.065),
    ...chime(60, 0.035, 1.8, 0.055),
    ...chime(64, 0.07, 1.8, 0.05),
    ...chime(67, 0.105, 1.9, 0.05),
    ...chime(74, 0.14, 2.0, 0.035),
  ],
  winner: [
    ...chime(67, 0, 0.45, 0.065),
    ...chime(72, 0.15, 0.45, 0.065),
    ...chime(76, 0.3, 0.45, 0.065),
    ...chime(79, 0.45, 0.55, 0.065),
    ...chime(84, 0.66, 1.6, 0.06),
    { freq: midi(60), at: 0.66, duration: 1.6, volume: 0.06, attack: 0.04 },
    { freq: midi(64), at: 0.66, duration: 1.6, volume: 0.045, attack: 0.04 },
  ],
  unlock: [...chime(76, 0, 0.4, 0.045), ...chime(81, 0.1, 0.6, 0.045)],
};

export interface SoundSettings {
  enabled: boolean;
  running: boolean;
  supported: boolean;
}

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

function audioConstructor(): typeof AudioContext | undefined {
  return window.AudioContext || (window as AudioWindow).webkitAudioContext;
}

export class BoardSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = new Set<OscillatorNode>();
  private previous: ClientState | null = null;
  private active = false;
  private pendingConfirmation = false;
  private listeners = new Set<() => void>();
  private settings: SoundSettings;

  constructor() {
    let enabled = true;
    try {
      enabled = window.localStorage.getItem(STORAGE_KEY) !== "off";
    } catch {}
    this.settings = { enabled, running: false, supported: Boolean(audioConstructor()) };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.settings;

  private sync = () => {
    const running = this.ctx?.state === "running";
    if (this.settings.running !== running) {
      this.settings = { ...this.settings, running };
      this.emit();
    }
  };

  private emit() {
    this.listeners.forEach((listener) => listener());
  }

  private setEnabled(enabled: boolean) {
    this.settings = { ...this.settings, enabled };
    try {
      window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
    } catch {}
    this.emit();
  }

  private ensureContext(): AudioContext | null {
    if (!this.active) return null;
    if (this.ctx && this.ctx.state !== "closed") return this.ctx;
    const Ctor = audioConstructor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      ctx.addEventListener("statechange", this.onStateChange);
      return ctx;
    } catch {
      return null;
    }
  }

  private onStateChange = () => {
    if (!this.active) return;
    this.finishUnlock();
    this.sync();
  };

  private finishUnlock() {
    if (this.active && this.ctx?.state === "running" && this.pendingConfirmation) {
      this.pendingConfirmation = false;
      if (this.settings.enabled) this.play("unlock");
    }
    this.sync();
  }

  private unlock(confirm: boolean) {
    if (!this.settings.enabled || !this.active) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "running") {
      if (confirm && !this.settings.running) this.play("unlock");
      this.sync();
      return;
    }
    if (confirm) this.pendingConfirmation = true;
    try {
      const result = ctx.resume();
      if (result) {
        result
          .then(() => {
            if (this.ctx === ctx) this.finishUnlock();
          })
          .catch(() => this.sync());
      }
      this.finishUnlock();
    } catch {
      this.sync();
    }
  }

  private onGesture = (event: Event) => {
    if (!this.settings.enabled || this.ctx?.state === "running") return;
    const target = event.target;
    // The sound button decides itself whether to unlock or mute.
    if (target instanceof Element && target.closest("[data-board-sound-toggle]")) return;
    this.unlock(true);
  };

  private onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    const enabled = event.newValue !== "off";
    this.settings = { ...this.settings, enabled };
    if (!enabled) {
      this.pendingConfirmation = false;
      this.silence();
    }
    this.emit();
  };

  start() {
    if (this.active) return;
    this.active = true;
    this.reset();
    const events = ["pointerdown", "pointerup", "touchend", "click", "keydown"];
    events.forEach((name) => window.addEventListener(name, this.onGesture, true));
    window.addEventListener("storage", this.onStorage);
    if (this.settings.enabled) this.unlock(false);
  }

  stop() {
    this.active = false;
    const events = ["pointerdown", "pointerup", "touchend", "click", "keydown"];
    events.forEach((name) => window.removeEventListener(name, this.onGesture, true));
    window.removeEventListener("storage", this.onStorage);
    this.reset();
    this.pendingConfirmation = false;
    for (const voice of this.voices) {
      try {
        voice.stop();
      } catch {}
    }
    this.voices.clear();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (ctx) {
      ctx.removeEventListener("statechange", this.onStateChange);
      try {
        void ctx.close().catch(() => {});
      } catch {}
    }
    this.sync();
  }

  reset() {
    this.previous = null;
  }

  update(state: ClientState) {
    if (!this.active) return;
    const cue = detectSoundCue(this.previous, state);
    this.previous = state;
    if (cue) this.play(cue);
  }

  toggle() {
    if (!this.active) return;
    // First activation of a locked control turns sound on rather than muting it.
    if (this.settings.enabled && this.settings.supported && this.ctx?.state !== "running") {
      this.unlock(true);
      return;
    }
    if (this.settings.enabled) {
      this.setEnabled(false);
      this.pendingConfirmation = false;
      this.silence();
      return;
    }
    this.setEnabled(true);
    const wasRunning = this.ctx?.state === "running";
    this.unlock(true);
    if (wasRunning) this.play("unlock");
  }

  private silence() {
    const ctx = this.ctx;
    const master = this.master;
    this.master = null;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    try {
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.04);
    } catch {}
    for (const voice of this.voices) {
      try {
        voice.stop(now + 0.05);
      } catch {}
    }
  }

  private output(ctx: AudioContext): GainNode {
    if (this.master) return this.master;
    const master = ctx.createGain();
    master.gain.value = 0.8;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2600;
    filter.Q.value = 0.5;
    master.connect(filter);
    filter.connect(ctx.destination);
    this.master = master;
    return master;
  }

  private play(cue: SoundCue) {
    const ctx = this.ctx;
    if (!this.active || !this.settings.enabled || !ctx || ctx.state !== "running") return;
    try {
      const output = this.output(ctx);
      const base = ctx.currentTime + 0.015;
      for (const note of CUES[cue]) {
        const start = base + (note.at ?? 0);
        const end = start + note.duration;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = note.type ?? "sine";
        osc.frequency.setValueAtTime(note.freq, start);
        if (note.endFreq) osc.frequency.exponentialRampToValueAtTime(note.endFreq, end);
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(note.volume, start + (note.attack ?? 0.015));
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        gain.gain.linearRampToValueAtTime(0, end + 0.02);
        osc.connect(gain);
        gain.connect(output);
        this.voices.add(osc);
        osc.onended = () => {
          this.voices.delete(osc);
          osc.disconnect();
          gain.disconnect();
        };
        osc.start(start);
        osc.stop(end + 0.03);
      }
    } catch {
      // Audio is supplementary; never interrupt the game if the browser rejects it.
    }
  }
}
