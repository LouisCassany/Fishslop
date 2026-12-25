import test from 'node:test';
import assert from 'node:assert/strict';
import { Euler, Quaternion, Vector3 } from 'three';
import { applyAxisDeadzone, mapGamepadSnapshot, type GamepadSnapshot } from './gamepadMath';
import { COCKPIT_LOCAL_EYE, clampFpvLook, computeCockpitEyeWorld, deviceOrientationToQuaternion } from './xrMath';

function makePad(overrides: Partial<GamepadSnapshot> = {}) {
  const buttons: { pressed: boolean; value: number }[] = overrides.buttons
    ? overrides.buttons.map((b) => ({ ...b }))
    : Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  return {
    id: overrides.id ?? '8BitDo Pro 2 (STANDARD GAMEPAD Vendor: 2dc8 Product: 6003)',
    mapping: overrides.mapping ?? 'standard',
    axes: overrides.axes ? [...overrides.axes] : [0, 0, 0, 0],
    buttons,
  };
}

test('applyAxisDeadzone zeros drift inside deadzone and rescales smoothly', () => {
  assert.equal(applyAxisDeadzone(0.1, 0.16), 0);
  assert.equal(applyAxisDeadzone(-0.15, 0.16), 0);
  assert.equal(applyAxisDeadzone(1, 0.16), 1);
  assert.equal(applyAxisDeadzone(-1, 0.16), -1);
  const mid = applyAxisDeadzone(0.58, 0.16);
  assert.ok(Math.abs(mid - 0.5) < 1e-6);
});

test('mapGamepadSnapshot maps 8BitDo left stick, D-Pad fallback, depth triggers, and boost', () => {
  const padStick = makePad({ axes: [0.58, 0, 0, 0] });
  const r1 = mapGamepadSnapshot(padStick);
  assert.ok(Math.abs(r1.moveX - 0.5) < 1e-6);
  assert.equal(r1.moveY, 0);

  const padDiag = makePad({ axes: [1, -1, 0, 0] });
  const rDiag = mapGamepadSnapshot(padDiag);
  assert.ok(Math.abs(Math.hypot(rDiag.moveX, rDiag.moveY) - 1) < 1e-6);

  // D-Pad steering fallback when stick is neutral
  const padDpad = makePad();
  padDpad.buttons[12] = { pressed: true, value: 1 }; // Up
  padDpad.buttons[14] = { pressed: true, value: 1 }; // Left
  padDpad.buttons[5] = { pressed: true, value: 1 };  // RB rise
  padDpad.buttons[7] = { pressed: false, value: 0.6 }; // RT analog boost
  const r2 = mapGamepadSnapshot(padDpad);
  assert.ok(Math.abs(r2.moveX + Math.SQRT1_2) < 1e-5);
  assert.ok(Math.abs(r2.moveY - Math.SQRT1_2) < 1e-5);
  assert.equal(r2.rise, 1);
  assert.equal(r2.boost, true);

  // LT dives
  const padDive = makePad();
  padDive.buttons[6] = { pressed: false, value: 0.8 };
  const r3 = mapGamepadSnapshot(padDive);
  assert.ok(Math.abs(r3.rise + 0.8) < 1e-6);

  // A, B, or L3 also boost
  for (const idx of [0, 1, 10]) {
    const p = makePad();
    p.buttons[idx] = { pressed: true, value: 1 };
    assert.equal(mapGamepadSnapshot(p).boost, true);
  }
});

test('mapGamepadSnapshot handles right stick axis 3 and non-standard D-Input axis 5', () => {
  const standardLook = makePad({ axes: [0, 0, 1, -0.59] });
  const rStd = mapGamepadSnapshot(standardLook);
  assert.equal(rStd.lookX, 1);
  assert.ok(Math.abs(rStd.lookY + 0.5) < 1e-6);

  const dInputLook = makePad({ axes: [0, 0, -1, 0, 0, 1] });
  const rD = mapGamepadSnapshot(dInputLook);
  assert.equal(rD.lookX, -1);
  assert.equal(rD.lookY, 1);
});

test('mapGamepadSnapshot fires edge-triggered exploration actions once per press', () => {
  const pad = makePad();
  pad.buttons[2] = { pressed: true, value: 1 }; // X -> nextWorld
  pad.buttons[3] = { pressed: true, value: 1 }; // Y -> view
  pad.buttons[9] = { pressed: true, value: 1 }; // Start -> pause + confirm
  pad.buttons[8] = { pressed: true, value: 1 }; // Select -> compass
  pad.buttons[11] = { pressed: true, value: 1 }; // R3 -> night

  const first = mapGamepadSnapshot(pad);
  assert.equal(first.justPressed.nextWorld, true);
  assert.equal(first.justPressed.view, true);
  assert.equal(first.justPressed.pause, true);
  assert.equal(first.justPressed.compass, true);
  assert.equal(first.justPressed.night, true);
  assert.equal(first.justPressed.confirm, true);

  const held = mapGamepadSnapshot(pad, first.nextButtons);
  assert.equal(held.justPressed.nextWorld, false);
  assert.equal(held.justPressed.view, false);
  assert.equal(held.justPressed.pause, false);
  assert.equal(held.justPressed.compass, false);
  assert.equal(held.justPressed.night, false);
  assert.equal(held.justPressed.confirm, false);
});

test('xrMath computes cockpit eye position, clamps FPV look, and yields unit gyro quaternions', () => {
  const eye = computeCockpitEyeWorld(new Vector3(10, -5, 20), 0, 0, 0, new Vector3());
  assert.ok(Math.abs(eye.x - 10) < 1e-6);
  assert.ok(Math.abs(eye.y - (-5 + COCKPIT_LOCAL_EYE.y * 0.85)) < 1e-6);
  assert.ok(Math.abs(eye.z - (20 + COCKPIT_LOCAL_EYE.z * 0.85)) < 1e-6);

  const eyeRot = computeCockpitEyeWorld(new Vector3(3, 12, -7), 0.7, 0.25, -0.35, new Vector3());
  const expected = COCKPIT_LOCAL_EYE.clone()
    .applyEuler(new Euler(0.25 * 0.4, 0, -0.35 * 0.3, 'YXZ'))
    .multiplyScalar(0.85)
    .applyAxisAngle(new Vector3(0, 1, 0), 0.7)
    .add(new Vector3(3, 12, -7));
  assert.ok(eyeRot.distanceTo(expected) < 1e-6);

  const clamped = clampFpvLook(4, -3);
  assert.equal(clamped.yaw, 1.9);
  assert.equal(clamped.pitch, -0.85);

  const q = deviceOrientationToQuaternion(45, 90, 0, 0, new Quaternion());
  assert.ok(Math.abs(q.length() - 1) < 1e-5);
});
