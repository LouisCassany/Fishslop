import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME_BLUEPRINTS } from './biomes';
import { SUB, WORLD } from './config';
import { OpenWorld } from './openWorld';
import { Sim, idleInput } from './sim';

test('OpenWorld spaces neighboring biomes ~30 seconds apart at cruise speed', () => {
  const cruiseSpeed = SUB.thrust / SUB.drag; // terminal cruise speed (m/s)
  const travelSeconds = WORLD.biomeSpacing / cruiseSpeed;
  assert.ok(travelSeconds >= 25 && travelSeconds <= 38, `expected ~30s travel between biomes, got ${travelSeconds.toFixed(1)}s`);
});

test('OpenWorld spawns Coral Atoll at origin and places all 8 distinct biomes in nearby ring', () => {
  const ow = new OpenWorld(4242);
  const spawnSample = ow.sampleBiome(WORLD.spawn.x, WORLD.spawn.z);
  assert.equal(spawnSample.primary.id, 'coral-atoll');

  const nearby = ow.getNearbyBiomes(WORLD.spawn.x, WORLD.spawn.z, BIOME_BLUEPRINTS.length);
  const ids = new Set(nearby.map((b) => b.biome.id));
  assert.equal(ids.size, BIOME_BLUEPRINTS.length, 'all 8 distinct biomes must surround spawn');

  for (const b of nearby) {
    if (b.biome.id === 'coral-atoll') continue;
    assert.ok(b.dist < WORLD.biomeSpacing * 1.85, `${b.biome.id} too far from spawn: ${b.dist}`);
  }
});

test('OpenWorld is deterministic per seed and smooth across biome borders', () => {
  const a = new OpenWorld(1337);
  const b = new OpenWorld(1337);
  const c = new OpenWorld(9999);

  assert.equal(a.heightAt(120, -210), b.heightAt(120, -210));
  assert.equal(a.sampleBiome(120, -210).primary.id, b.sampleBiome(120, -210).primary.id);
  assert.notDeepEqual(a.generateChunk(0, -3).rocks, c.generateChunk(0, -3).rocks);

  // Sample finely along a line spanning from Coral Atoll to a neighboring biome; no vertical cliffs/NaNs.
  let prev = a.heightAt(0, 0);
  for (let z = -2; z >= -360; z -= 2) {
    const h = a.heightAt(0, z);
    assert.ok(Number.isFinite(h) && h >= 0.2, `invalid height at z=${z}: ${h}`);
    assert.ok(Math.abs(h - prev) < 6, `discontinuous cliff at z=${z}: ${prev} -> ${h}`);
    prev = h;
  }
});

test('OpenWorld generateChunk builds grounded landmarks and biome-faithful flora', () => {
  const ow = new OpenWorld(4242);
  const centerChunk = ow.generateChunk(0, -1);
  assert.ok(centerChunk.columns.length + centerChunk.arches.length + centerChunk.spires.length + centerChunk.vents.length > 0);
  assert.ok(centerChunk.rocks.length > 0);
});

test('Sim tracks biome discovery and emits biome-enter after sailing across a border', () => {
  const ow = new OpenWorld(4242);
  const sim = new Sim(ow, false);
  const startId = sim.currentBiome.id;
  const target = sim.getNearbyBiomes(8).find((d) => d.biome.id !== startId);
  assert.ok(target, 'expected a distinct neighboring biome');

  // Place submarine inside neighboring biome and step past debounce window.
  sim.sub.pos.set(target.x, 18, target.z);
  for (let i = 0; i < 60; i++) {
    sim.step(idleInput(), 1 / 60, false);
  }
  const events = sim.drainEvents();
  const enter = events.find((e) => e.type === 'biome-enter');
  assert.ok(enter, 'should emit biome-enter event');
  assert.equal(sim.currentBiome.id, target.biome.id);
  assert.ok(sim.discoveredBiomes.has(target.biome.id));
});
