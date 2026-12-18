import type { SimInput } from '../core/sim';
import { computePinchDelta, resolveBoost, resolveVerticalHold } from '../core/touchMath';
import { GamepadManager } from './gamepad';

export type Action = 'shop' | 'pause' | 'night' | 'mute' | 'sonar' | 'view' | 'confirm';

export interface TouchInputState {
  x: number;
  y: number;
  riseHeld: boolean;
  diveHeld: boolean;
  feed: boolean;
  stickBoost: boolean;
  buttonBoost: boolean;
}

/**
 * Keyboard, mouse, touch, and Bluetooth gamepad (8BitDo) folded into one SimInput.
 * Discrete actions (shop, pause, view…) are dispatched to a handler; held controls are polled.
 */
export class Input {
  private readonly keys = new Set<string>();
  private sonarQueued = false;
  private feedQueued = false;
  private dragPointer = -1;
  private lastX = 0;
  private lastY = 0;
  private readonly activePointers = new Map<number, { x: number; y: number; type: string }>();
  private pinchDist: number | null = null;
  readonly gamepad = new GamepadManager();
  enabled = false;
  onClearTouch?: () => void;
  onTouchDetected?: () => void;

  /** Virtual stick / buttons written by the touch UI. */
  readonly touch: TouchInputState = {
    x: 0,
    y: 0,
    riseHeld: false,
    diveHeld: false,
    feed: false,
    stickBoost: false,
    buttonBoost: false,
  };

  constructor(
    surface: HTMLElement,
    private readonly onAction: (a: Action) => void,
    private readonly onOrbit: (dx: number, dy: number) => void,
    private readonly onZoom: (d: number) => void,
  ) {
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    window.addEventListener('blur', () => this.clear());
    surface.addEventListener('pointerdown', this.pointerDown);
    window.addEventListener('pointermove', this.pointerMove);
    window.addEventListener('pointerup', this.pointerUp);
    window.addEventListener('pointercancel', this.pointerUp);
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.enabled) this.onZoom(e.deltaY);
    }, { passive: false });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private isTyping(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    return Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'));
  }

  private readonly keyDown = (e: KeyboardEvent) => {
    if (this.isTyping(e)) return;
    const k = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k) && this.enabled) e.preventDefault();
    if (e.repeat) {
      this.keys.add(k);
      return;
    }
    this.keys.add(k);
    switch (k) {
      case 'KeyB': this.onAction('shop'); break;
      case 'Escape': case 'KeyP': this.onAction('pause'); break;
      case 'KeyN': this.onAction('night'); break;
      case 'KeyM': this.onAction('mute'); break;
      case 'KeyV': this.onAction('view'); break;
      case 'Space':
        if (this.enabled) this.feedQueued = true;
        break;
      case 'KeyF': case 'KeyR':
        if (this.enabled) this.sonarQueued = true;
        break;
    }
  };

  private readonly keyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly pointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') this.onTouchDetected?.();
    if (!this.enabled) return;

    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (this.activePointers.size === 1) {
      this.dragPointer = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.pinchDist = null;
    } else if (this.activePointers.size >= 2) {
      this.dragPointer = -1;
      const pts = Array.from(this.activePointers.values());
      this.pinchDist = computePinchDelta(pts[0], pts[1], null).dist;
    }
  };

  private readonly pointerMove = (e: PointerEvent) => {
    const tracked = this.activePointers.get(e.pointerId);
    if (!tracked) return;
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    if (!this.enabled) return;

    if (this.activePointers.size >= 2) {
      const pts = Array.from(this.activePointers.values());
      const pinch = computePinchDelta(pts[0], pts[1], this.pinchDist);
      this.pinchDist = pinch.dist;
      if (Math.abs(pinch.zoomDelta) > 0.01) this.onZoom(pinch.zoomDelta);
      return;
    }

    if (e.pointerId !== this.dragPointer) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.onOrbit(dx, dy);
  };

  private readonly pointerUp = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.delete(e.pointerId);
    this.pinchDist = null;

    if (this.activePointers.size === 1) {
      const [remId, remPos] = Array.from(this.activePointers.entries())[0];
      this.dragPointer = remId;
      this.lastX = remPos.x;
      this.lastY = remPos.y;
    } else {
      this.dragPointer = -1;
    }
  };

  queueSonar(): void {
    this.sonarQueued = true;
  }

  queueFeed(): void {
    this.feedQueued = true;
  }

  clear(): void {
    this.keys.clear();
    this.activePointers.clear();
    this.dragPointer = -1;
    this.pinchDist = null;
    this.sonarQueued = false;
    this.feedQueued = false;
    Object.assign(this.touch, {
      x: 0,
      y: 0,
      riseHeld: false,
      diveHeld: false,
      feed: false,
      stickBoost: false,
      buttonBoost: false,
    });
    this.onClearTouch?.();
  }

  /** Polls gamepad menu buttons while on title/pause/shop screens. */
  pollMenuGamepad(): void {
    const pad = this.gamepad.poll();
    if (!pad) return;
    if (pad.justPressed.confirm) this.onAction('confirm');
    if (pad.justPressed.pause) this.onAction('pause');
    if (pad.justPressed.shop) this.onAction('shop');
  }

  poll(cameraYaw: number, arrowOrbit: (dx: number, dy: number) => void, dt: number): SimInput {
    const pad = this.gamepad.poll();
    if (pad) {
      if (pad.justPressed.pause) this.onAction('pause');
      if (pad.justPressed.shop) this.onAction('shop');
      if (pad.justPressed.night) this.onAction('night');
      if (pad.justPressed.view) this.onAction('view');
      if (pad.justPressed.sonar && this.enabled) this.sonarQueued = true;
    }

    const k = this.keys;
    const has = (...codes: string[]) => codes.some((c) => k.has(c));
    let x = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0) + this.touch.x + (pad?.moveX ?? 0);
    let y = (has('KeyW') ? 1 : 0) - (has('KeyS') ? 1 : 0) + this.touch.y + (pad?.moveY ?? 0);
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    const touchRise = resolveVerticalHold(this.touch.riseHeld, this.touch.diveHeld);
    const rise = Math.max(
      -1,
      Math.min(1, (has('KeyE') ? 1 : 0) - (has('KeyQ', 'KeyC', 'ControlLeft') ? 1 : 0) + touchRise + (pad?.rise ?? 0)),
    );

    // Arrow keys or gamepad right stick orbit/look the camera.
    const ax = (has('ArrowRight') ? 1 : 0) - (has('ArrowLeft') ? 1 : 0);
    const ay = (has('ArrowDown') ? 1 : 0) - (has('ArrowUp') ? 1 : 0);
    const lookX = ax * 260 + (pad?.lookX ?? 0) * 300;
    const lookY = ay * 200 + (pad?.lookY ?? 0) * 220;
    if ((Math.abs(lookX) > 0.01 || Math.abs(lookY) > 0.01) && this.enabled) {
      arrowOrbit(lookX * dt, lookY * dt);
    }

    const sonar = this.sonarQueued;
    this.sonarQueued = false;
    const queuedFeed = this.feedQueued;
    this.feedQueued = false;
    if (!this.enabled) return { moveX: 0, moveY: 0, rise: 0, cameraYaw, boost: false, feed: false, sonar: false };
    return {
      moveX: x,
      moveY: y,
      rise,
      cameraYaw,
      boost: resolveBoost(has('ShiftLeft', 'ShiftRight'), this.touch.stickBoost, this.touch.buttonBoost) || Boolean(pad?.boost),
      feed: has('Space') || this.touch.feed || queuedFeed || Boolean(pad?.feed),
      sonar,
    };
  }
}
