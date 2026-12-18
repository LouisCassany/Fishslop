import { mapGamepadSnapshot, type GamepadPollResult } from '../core/gamepadMath';

export interface ConnectedPadInfo {
  index: number;
  id: string;
  mapping: string;
  axesCount: number;
  buttonsCount: number;
}

/**
 * Manages Bluetooth / USB Gamepad API polling and haptic rumble for 8BitDo and standard controllers.
 */
export class GamepadManager {
  private prevButtons = new Map<number, boolean[]>();
  private activePad: ConnectedPadInfo | null = null;
  onConnectionChange?: (pad: ConnectedPadInfo | null) => void;

  constructor() {
    window.addEventListener('gamepadconnected', (e) => {
      this.refreshActive();
      if (!this.activePad) {
        const g = e.gamepad;
        this.activePad = {
          index: g.index,
          id: g.id,
          mapping: g.mapping,
          axesCount: g.axes.length,
          buttonsCount: g.buttons.length,
        };
      }
      this.onConnectionChange?.(this.activePad);
    });

    window.addEventListener('gamepaddisconnected', (e) => {
      this.prevButtons.delete(e.gamepad.index);
      this.refreshActive();
      this.onConnectionChange?.(this.activePad);
    });
  }

  get connected(): ConnectedPadInfo | null {
    return this.activePad;
  }

  refreshActive(): ConnectedPadInfo | null {
    const pads = this.readPads();
    const chosen = pads.find((p) => p.mapping === 'standard') ?? pads[0] ?? null;
    this.activePad = chosen
      ? {
          index: chosen.index,
          id: chosen.id,
          mapping: chosen.mapping,
          axesCount: chosen.axes.length,
          buttonsCount: chosen.buttons.length,
        }
      : null;
    return this.activePad;
  }

  private readPads(): Gamepad[] {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    try {
      const list = navigator.getGamepads();
      const out: Gamepad[] = [];
      for (const g of list) {
        if (g && g.connected) out.push(g);
      }
      return out;
    } catch {
      return [];
    }
  }

  poll(): GamepadPollResult | null {
    const pads = this.readPads();
    const pad = pads.find((p) => p.index === this.activePad?.index) ?? pads.find((p) => p.mapping === 'standard') ?? pads[0];
    if (!pad) {
      if (this.activePad) {
        this.activePad = null;
        this.onConnectionChange?.(null);
      }
      return null;
    }

    if (!this.activePad || this.activePad.index !== pad.index) {
      this.activePad = {
        index: pad.index,
        id: pad.id,
        mapping: pad.mapping,
        axesCount: pad.axes.length,
        buttonsCount: pad.buttons.length,
      };
      this.onConnectionChange?.(this.activePad);
    }

    const prev = this.prevButtons.get(pad.index) ?? [];
    const res = mapGamepadSnapshot(
      {
        id: pad.id,
        mapping: pad.mapping,
        axes: pad.axes,
        buttons: pad.buttons,
      },
      prev,
    );
    this.prevButtons.set(pad.index, res.nextButtons);
    return res;
  }

  rumble(durationMs: number, weak = 0.35, strong = 0.15): void {
    const pads = this.readPads();
    const pad = pads.find((p) => p.index === this.activePad?.index) ?? pads[0];
    const actuator = (pad as Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: Record<string, number>) => Promise<unknown> } })?.vibrationActuator;
    if (!actuator?.playEffect) return;
    try {
      void actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: weak,
        strongMagnitude: strong,
      });
    } catch {
      // Ignore browsers where vibrationActuator rejects in background or unsupported mode.
    }
  }
}
