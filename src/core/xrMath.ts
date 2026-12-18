import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

const _eyeOffset = new Vector3();
const _subEuler = new Euler(0, 0, 0, 'YXZ');
const _subQuat = new Quaternion();

/**
 * Local cockpit eye position inside Submarine.root (already scaled by 0.85).
 * Positioned high inside the forward canopy, cleanly above the hull roof.
 */
export const COCKPIT_LOCAL_EYE = new Vector3(0, 1.06, -1.28);

export function computeCockpitEyeWorld(
  subPos: Vector3,
  heading: number,
  pitch: number,
  bank: number,
  out: Vector3,
): Vector3 {
  _subEuler.set(pitch * 0.4, heading, bank * 0.3, 'YXZ');
  _subQuat.setFromEuler(_subEuler);
  _eyeOffset.copy(COCKPIT_LOCAL_EYE).multiplyScalar(0.85).applyQuaternion(_subQuat);
  return out.copy(subPos).add(_eyeOffset);
}

export function clampFpvLook(yawOffset: number, pitchOffset: number): { yaw: number; pitch: number } {
  return {
    yaw: MathUtils.clamp(yawOffset, -1.9, 1.9),
    pitch: MathUtils.clamp(pitchOffset, -0.85, 0.95),
  };
}

const _zee = new Vector3(0, 0, 1);
const _euler = new Euler();
const _q0 = new Quaternion();
const _q1 = new Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X

/**
 * Converts DeviceOrientation alpha/beta/gamma (degrees) + screen rotation into
 * a smooth camera quaternion suitable for holding a phone up to look around.
 */
export function deviceOrientationToQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenAngleDeg: number,
  out: Quaternion,
): Quaternion {
  const alpha = MathUtils.degToRad(alphaDeg);
  const beta = MathUtils.degToRad(betaDeg);
  const gamma = MathUtils.degToRad(gammaDeg);
  const orient = MathUtils.degToRad(screenAngleDeg);

  _euler.set(beta, alpha, -gamma, 'YXZ');
  out.setFromEuler(_euler);
  out.multiply(_q1);
  _q0.setFromAxisAngle(_zee, -orient);
  out.multiply(_q0);
  return out;
}
