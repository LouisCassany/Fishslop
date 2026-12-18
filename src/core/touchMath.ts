export interface Point2D {
  x: number;
  y: number;
}

export interface StickResult {
  x: number;
  y: number;
  knobX: number;
  knobY: number;
  boost: boolean;
}

export interface PinchResult {
  dist: number;
  zoomDelta: number;
}

/**
 * Computes normalized analog stick steering with a smooth radial deadzone,
 * clamped knob coordinates, and outer-edge boost hysteresis that cleanly resets.
 */
export function computeStickState(
  dx: number,
  dy: number,
  radius: number,
  deadzoneRatio = 0.14,
  boostThresholdRatio = 1.12,
): StickResult {
  if (radius <= 0) {
    return { x: 0, y: 0, knobX: 0, knobY: 0, boost: false };
  }
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { x: 0, y: 0, knobX: 0, knobY: 0, boost: false };
  }
  const clamped = Math.min(dist, radius);
  const ux = dx / dist;
  const uy = dy / dist;
  const knobX = ux * clamped;
  const knobY = uy * clamped;

  const deadzone = radius * deadzoneRatio;
  if (dist <= deadzone) {
    return { x: 0, y: 0, knobX, knobY, boost: false };
  }

  const normalizedMag = Math.min(1, (dist - deadzone) / Math.max(1e-6, radius - deadzone));
  return {
    x: ux * normalizedMag,
    y: -uy * normalizedMag,
    knobX,
    knobY,
    boost: dist >= radius * boostThresholdRatio,
  };
}

/**
 * Computes two-finger pinch distance and zoom delta compatible with ChaseCamera.zoom().
 * Spreading fingers apart returns negative delta (zoom in); pinching together returns positive delta (zoom out).
 */
export function computePinchDelta(p1: Point2D, p2: Point2D, prevDist: number | null): PinchResult {
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (prevDist === null || prevDist <= 0) {
    return { dist, zoomDelta: 0 };
  }
  return {
    dist,
    zoomDelta: (prevDist - dist) * 4.5,
  };
}

export function resolveVerticalHold(riseHeld: boolean, diveHeld: boolean): number {
  return (riseHeld ? 1 : 0) - (diveHeld ? 1 : 0);
}

export function resolveBoost(keyBoost: boolean, stickBoost: boolean, buttonBoost: boolean): boolean {
  return keyBoost || stickBoost || buttonBoost;
}
