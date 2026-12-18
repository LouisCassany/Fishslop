import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePinchDelta,
  computeStickState,
  resolveBoost,
  resolveVerticalHold,
} from './touchMath';
import { generateLayout } from './layout';
import { Sim } from './sim';
import { Terrain } from './terrain';

test('computeStickState applies radial deadzone and clamps knob to radius', () => {
  const inside = computeStickState(3, 4, 50, 0.14);
  assert.equal(inside.x, 0);
  assert.equal(inside.y, 0);
  assert.equal(inside.boost, false);

  const up = computeStickState(0, -100, 50, 0.14);
  assert.equal(up.knobX, 0);
  assert.equal(up.knobY, -50);
  assert.equal(up.x, 0);
  assert.equal(up.y, 1);
  assert.equal(up.boost, true);
});

test('computeStickState resets boost when pulled back inside boost rim', () => {
  const outer = computeStickState(0, -60, 50, 0.14, 1.12);
  assert.equal(outer.boost, true);

  const inner = computeStickState(0, -40, 50, 0.14, 1.12);
  assert.equal(inner.boost, false);

  const released = computeStickState(0, 0, 50);
  assert.equal(released.boost, false);
  assert.equal(released.x, 0);
  assert.equal(released.y, 0);
});

test('computePinchDelta produces zoom in on spread and zoom out on pinch', () => {
  const p1 = { x: 100, y: 200 };
  const p2 = { x: 200, y: 200 };
  const init = computePinchDelta(p1, p2, null);
  assert.equal(init.dist, 100);
  assert.equal(init.zoomDelta, 0);

  const spread = computePinchDelta(p1, { x: 240, y: 200 }, init.dist);
  assert.equal(spread.dist, 140);
  assert.ok(spread.zoomDelta < 0);

  const pinch = computePinchDelta(p1, { x: 170, y: 200 }, spread.dist);
  assert.equal(pinch.dist, 70);
  assert.ok(pinch.zoomDelta > 0);
});

test('resolveVerticalHold and resolveBoost combine multi-touch inputs cleanly', () => {
  assert.equal(resolveVerticalHold(false, false), 0);
  assert.equal(resolveVerticalHold(true, false), 1);
  assert.equal(resolveVerticalHold(false, true), -1);
  assert.equal(resolveVerticalHold(true, true), 0);

  assert.equal(resolveBoost(false, false, false), false);
  assert.equal(resolveBoost(false, true, false), true);
  assert.equal(resolveBoost(false, false, true), true);
});

test('Sim responds to touch steering, vertical hold, feeding, and sonar', () => {
  const terrain = new Terrain();
  const layout = generateLayout(terrain);
  const sim = Sim.newGame(terrain, layout.colliders);
  const startZ = sim.sub.pos.z;
  const startY = sim.sub.pos.y;

  for (let i = 0; i < 30; i++) {
    sim.step(
      { moveX: 0, moveY: 1, rise: 1, cameraYaw: 0, boost: true, feed: i === 0, sonar: i === 0 },
      1 / 60,
      false,
    );
  }

  assert.ok(sim.sub.pos.z < startZ, 'sub should move forward along -Z');
  assert.ok(sim.sub.pos.y > startY, 'sub should rise when rise=1');
  assert.ok(sim.stats.pelletsDropped >= 1, 'sub should drop food pellet');
  assert.ok(sim.sonarCooldown > 0, 'sonar ping should start cooldown');
});
