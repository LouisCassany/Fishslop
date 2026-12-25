export interface GamepadButtonState {
  pressed: boolean;
  value: number;
}

export interface GamepadSnapshot {
  id: string;
  mapping: string;
  axes: readonly number[];
  buttons: readonly GamepadButtonState[];
}

export interface GamepadPollResult {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  rise: number;
  boost: boolean;
  justPressed: {
    nextWorld: boolean;
    compass: boolean;
    view: boolean;
    pause: boolean;
    night: boolean;
    confirm: boolean;
  };
  nextButtons: boolean[];
}

export function applyAxisDeadzone(raw: number, deadzone = 0.16): number {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const scaled = Math.min(1, (abs - deadzone) / Math.max(1e-6, 1 - deadzone));
  return Math.sign(raw) * scaled;
}

function btnPressed(buttons: readonly GamepadButtonState[], idx: number, threshold = 0.35): boolean {
  const b = buttons[idx];
  if (!b) return false;
  return b.pressed || b.value >= threshold;
}

function btnVal(buttons: readonly GamepadButtonState[], idx: number): number {
  const b = buttons[idx];
  if (!b) return 0;
  return b.pressed ? Math.max(1, b.value) : b.value;
}

/**
 * Maps a Web Gamepad snapshot (8BitDo X-Input, D-Input, Switch, or standard pads)
 * into Fishslop open-world exploration steering, camera look, depth, boost, and actions.
 */
export function mapGamepadSnapshot(
  snap: GamepadSnapshot,
  prevButtons: readonly boolean[] = [],
): GamepadPollResult {
  const axes = snap.axes;
  const btns = snap.buttons;

  // Left stick (axes 0, 1) with D-Pad (buttons 12-15) fallback.
  let moveX = applyAxisDeadzone(axes[0] ?? 0);
  let moveY = -applyAxisDeadzone(axes[1] ?? 0) || 0;
  const dpadX = (btnPressed(btns, 15) ? 1 : 0) - (btnPressed(btns, 14) ? 1 : 0);
  const dpadY = (btnPressed(btns, 12) ? 1 : 0) - (btnPressed(btns, 13) ? 1 : 0);
  if (moveX === 0 && moveY === 0 && (dpadX !== 0 || dpadY !== 0)) {
    moveX = dpadX;
    moveY = dpadY;
  }
  const moveLen = Math.hypot(moveX, moveY);
  if (moveLen > 1) {
    moveX /= moveLen;
    moveY /= moveLen;
  }

  // Right stick (axes 2, 3); some non-standard D-Input 8BitDo profiles expose axis 5 for RY.
  const rawRx = axes[2] ?? 0;
  const rawRy = axes.length >= 6 && Math.abs(axes[3] ?? 0) < 0.01 && Math.abs(axes[5] ?? 0) > 0.16 ? axes[5] : (axes[3] ?? 0);
  const lookX = applyAxisDeadzone(rawRx, 0.18);
  const lookY = applyAxisDeadzone(rawRy, 0.18);

  // Depth: RB (5) rises; LB (4) or LT (6) dives.
  const riseHeld = btnPressed(btns, 5);
  const diveHeld = btnPressed(btns, 4) || btnPressed(btns, 6, 0.25);
  const riseVal = riseHeld ? 1 : 0;
  const diveVal = diveHeld ? Math.max(btnPressed(btns, 4) ? 1 : 0, btnVal(btns, 6)) : 0;
  const rise = Math.max(-1, Math.min(1, riseVal - diveVal));

  // Boost: A (0), B (1), RT / R2 (7), or L3 stick click (10).
  const boost = btnPressed(btns, 0) || btnPressed(btns, 1) || btnPressed(btns, 7, 0.25) || btnPressed(btns, 10);

  const cur = btns.map((b) => Boolean(b.pressed || b.value >= 0.5));
  const edge = (idx: number) => Boolean(cur[idx] && !prevButtons[idx]);

  return {
    moveX,
    moveY,
    lookX,
    lookY,
    rise,
    boost,
    justPressed: {
      nextWorld: edge(2), // X / left face button -> new ocean seed
      compass: edge(8),   // Select / Minus -> nearby biome compass
      view: edge(3),      // Y / top face button -> 1st-person cockpit
      pause: edge(9),     // Start / Plus
      night: edge(11),    // R3
      confirm: edge(0) || edge(9),
    },
    nextButtons: cur,
  };
}
