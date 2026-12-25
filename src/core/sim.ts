import { Vector3 } from 'three';
import type { BiomeBlueprint, BiomeId } from './biomes';
import { FISH, SUB, WORLD } from './config';
import { createRng, type Rng } from './noise';
import type { BiomeDirection, BiomeSample, Collider, OpenWorld } from './openWorld';
import { SpatialHash } from './spatial';
import { getSpecies, type Species } from './species';

/**
 * Renderer-free open-world exploration simulation.
 * No walls, no hunger, no coins, no pellets, no sonar — just fluid piloting
 * across an endless Voronoi ocean where wildlife transforms from biome to biome.
 */

export interface Fish {
  id: number;
  species: string;
  biomeId: BiomeId;
  pos: Vector3;
  vel: Vector3;
  scale: number;
  wander: Vector3;
  wanderTimer: number;
  phase: number;
}

export interface Sub {
  pos: Vector3;
  vel: Vector3;
  heading: number;
  pitch: number;
  bank: number;
  prop: number;
  boosting: boolean;
}

export interface SimInput {
  /** Camera-relative stick: x = right, y = forward, each -1..1. */
  moveX: number;
  moveY: number;
  rise: number;
  cameraYaw: number;
  boost: boolean;
}

export const idleInput = (): SimInput => ({ moveX: 0, moveY: 0, rise: 0, cameraYaw: 0, boost: false });

export type GameEvent =
  | { type: 'biome-enter'; biome: BiomeBlueprint; firstVisit: boolean };

export class Sim {
  readonly openWorld: OpenWorld;
  readonly maxFish: number;
  fish: Fish[] = [];
  sub: Sub;
  biomeSample: BiomeSample;
  currentBiome: BiomeBlueprint;
  readonly discoveredBiomes = new Set<BiomeId>();
  distanceTraveled = 0;
  playTime = 0;
  time = 0;
  /** Colliders supplied by the active streamed chunks around the submarine. */
  private activeColliders: readonly Collider[] = [];
  private events: GameEvent[] = [];
  private nextId = 1;
  private spawnTimer = 0;
  private biomeDebounce = 0;
  private pendingBiome: BiomeId | null = null;
  private readonly rng: Rng;
  private readonly grid = new SpatialHash<Fish>(FISH.neighbourRadius);
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly tmp3 = new Vector3();
  private readonly steer = new Vector3();

  constructor(openWorld: OpenWorld, lowDetail = false) {
    this.openWorld = openWorld;
    this.maxFish = lowDetail ? FISH.maxResidentsLow : FISH.maxResidentsHigh;
    this.rng = createRng(openWorld.seed ^ 0x1f3a9);
    const startFloor = openWorld.heightAt(WORLD.spawn.x, WORLD.spawn.z);
    const startY = Math.max(startFloor + 6.5, WORLD.spawn.y);
    this.sub = {
      pos: new Vector3(WORLD.spawn.x, startY, WORLD.spawn.z),
      vel: new Vector3(),
      heading: 0,
      pitch: 0,
      bank: 0,
      prop: 0,
      boosting: false,
    };
    this.biomeSample = openWorld.sampleBiome(this.sub.pos.x, this.sub.pos.z);
    this.currentBiome = this.biomeSample.primary;
    this.discoveredBiomes.add(this.currentBiome.id);
    this.seedInitialWildlife();
  }

  setColliders(colliders: readonly Collider[]): void {
    this.activeColliders = colliders;
  }

  getNearbyBiomes(count = 8): BiomeDirection[] {
    return this.openWorld.getNearbyBiomes(this.sub.pos.x, this.sub.pos.z, count);
  }

  get speciesHereCount(): number {
    const ids = new Set<string>();
    for (const f of this.fish) ids.add(f.species);
    return ids.size;
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  private pickSpeciesForBiome(bp: BiomeBlueprint): Species {
    const candidates = bp.speciesIds.map((id) => getSpecies(id));
    let total = 0;
    for (const c of candidates) total += c.weight;
    let roll = this.rng() * total;
    for (const c of candidates) {
      roll -= c.weight;
      if (roll <= 0) return c;
    }
    return candidates[0];
  }

  private spawnFishAt(x: number, z: number, bp: BiomeBlueprint, forcedSpecies?: Species): Fish {
    const sp = forcedSpecies ?? this.pickSpeciesForBiome(bp);
    const floor = this.openWorld.heightAt(x, z);
    const yMin = floor + sp.altitude[0];
    const yMax = Math.min(WORLD.ceilingY - 2, floor + sp.altitude[1]);
    const y = Math.min(WORLD.ceilingY - 2, Math.max(floor + 2.2, yMin + this.rng() * Math.max(1, yMax - yMin)));
    const a = this.rng() * Math.PI * 2;
    const f: Fish = {
      id: this.nextId++,
      species: sp.id,
      biomeId: bp.id,
      pos: new Vector3(x, y, z),
      vel: new Vector3(Math.cos(a) * sp.speed, 0, Math.sin(a) * sp.speed),
      scale: sp.giant ? 0.9 + this.rng() * 0.25 : 0.78 + this.rng() * 0.44,
      wander: new Vector3(x, y, z),
      wanderTimer: 2 + this.rng() * 6,
      phase: this.rng() * Math.PI * 2,
    };
    this.fish.push(f);
    return f;
  }

  private seedInitialWildlife(): void {
    const bp = this.currentBiome;
    for (let i = 0; i < this.maxFish; i++) {
      const ang = this.rng() * Math.PI * 2;
      const dist = 6 + this.rng() * 48;
      this.spawnFishAt(this.sub.pos.x + Math.cos(ang) * dist, this.sub.pos.z + Math.sin(ang) * dist, bp);
    }
  }

  /** `attract` runs the living ocean behind the title screen without counting as play time. */
  step(input: SimInput, dt: number, attract = false): void {
    this.time += dt;
    if (!attract) this.playTime += dt;
    const prevX = this.sub.pos.x;
    const prevZ = this.sub.pos.z;
    this.stepSub(input, dt);
    if (!attract) {
      this.distanceTraveled += Math.hypot(this.sub.pos.x - prevX, this.sub.pos.z - prevZ);
    }
    this.updateBiomeTracking(dt, attract);
    this.stepFish(dt);
  }

  private updateBiomeTracking(dt: number, attract: boolean): void {
    this.biomeSample = this.openWorld.sampleBiome(this.sub.pos.x, this.sub.pos.z);
    const id = this.biomeSample.primary.id;
    if (id === this.currentBiome.id) {
      this.pendingBiome = null;
      this.biomeDebounce = 0;
      return;
    }
    // Brief debounce prevents flickering when cruising right along a curved Voronoi border.
    if (this.pendingBiome !== id) {
      this.pendingBiome = id;
      this.biomeDebounce = 0.65;
      return;
    }
    this.biomeDebounce -= dt;
    if (this.biomeDebounce <= 0) {
      this.currentBiome = this.biomeSample.primary;
      this.pendingBiome = null;
      if (!attract) {
        const firstVisit = !this.discoveredBiomes.has(this.currentBiome.id);
        this.discoveredBiomes.add(this.currentBiome.id);
        this.events.push({ type: 'biome-enter', biome: this.currentBiome, firstVisit });
      }
    }
  }

  private stepSub(input: SimInput, dt: number): void {
    const sub = this.sub;
    const thrust = SUB.thrust * (input.boost ? SUB.boostMultiplier : 1);
    // Rotate the camera-relative stick into world space (camera looks down -Z at yaw 0).
    const sin = Math.sin(input.cameraYaw);
    const cos = Math.cos(input.cameraYaw);
    let mx = input.moveX * cos - input.moveY * sin;
    let mz = -input.moveX * sin - input.moveY * cos;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    sub.vel.x += mx * thrust * dt;
    sub.vel.z += mz * thrust * dt;
    sub.vel.y += input.rise * SUB.verticalThrust * (input.boost ? 1.35 : 1) * dt;
    const damp = Math.exp(-SUB.drag * dt);
    sub.vel.multiplyScalar(damp);
    sub.boosting = input.boost && len > 0.1;

    sub.pos.addScaledVector(sub.vel, dt);
    this.constrain(sub.pos, sub.vel, SUB.radius);

    const hSpeed = Math.hypot(sub.vel.x, sub.vel.z);
    let turn = 0;
    if (hSpeed > 0.6 && len > 0.05) {
      const want = Math.atan2(-sub.vel.x, -sub.vel.z);
      turn = wrapAngle(want - sub.heading);
      sub.heading = wrapAngle(sub.heading + turn * Math.min(1, SUB.turnRate * dt));
    }
    const targetPitch = Math.max(-0.48, Math.min(0.48, sub.vel.y * 0.085));
    sub.pitch += (targetPitch - sub.pitch) * Math.min(1, 4 * dt);
    const targetBank = Math.max(-0.5, Math.min(0.5, -turn * 0.78 * Math.min(1, hSpeed / 5)));
    sub.bank += (targetBank - sub.bank) * Math.min(1, 3 * dt);
    sub.prop += dt * (4 + sub.vel.length() * 3.2);
  }

  /** Keep a body above the infinite floor, below the surface, and out of nearby streamed landmarks. */
  constrain(pos: Vector3, vel: Vector3, radius: number): void {
    const floor = this.openWorld.heightAt(pos.x, pos.z) + WORLD.floorClearance + radius * 0.5;
    if (pos.y < floor) { pos.y = floor; vel.y = Math.max(0, vel.y); }
    if (pos.y > WORLD.ceilingY) { pos.y = WORLD.ceilingY; vel.y = Math.min(0, vel.y); }
    for (const c of this.activeColliders) {
      const dy = c.h > 0 ? Math.max(0, Math.abs(pos.y - c.y) - c.h) * Math.sign(pos.y - c.y) : pos.y - c.y;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const min = c.r + radius;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = (min - d) / d;
        pos.x += dx * push;
        pos.y += dy * push;
        pos.z += dz * push;
        const nx = dx / d, ny = dy / d, nz = dz / d;
        const vn = vel.x * nx + vel.y * ny + vel.z * nz;
        if (vn < 0) { vel.x -= vn * nx; vel.y -= vn * ny; vel.z -= vn * nz; }
      }
    }
  }

  private stepFish(dt: number): void {
    const sx = this.sub.pos.x;
    const sz = this.sub.pos.z;
    const despawnSq = FISH.despawnDist * FISH.despawnDist;

    // Cull fish left far behind so wildlife smoothly evolves as you enter new biomes.
    const alive: Fish[] = [];
    for (const f of this.fish) {
      const dx = f.pos.x - sx;
      const dz = f.pos.z - sz;
      if (dx * dx + dz * dz <= despawnSq) alive.push(f);
    }
    this.fish = alive;

    // Gradually replenish up to maxFish biased ahead of the submarine's travel direction.
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.fish.length < this.maxFish) {
      this.spawnTimer = 0.08;
      const batch = Math.min(3, this.maxFish - this.fish.length);
      const fwdX = -Math.sin(this.sub.heading);
      const fwdZ = -Math.cos(this.sub.heading);
      const speed = Math.hypot(this.sub.vel.x, this.sub.vel.z);
      for (let i = 0; i < batch; i++) {
        // When moving, spawn mostly ahead so the upcoming biome reveals its life naturally.
        const a = speed > 1.5
          ? Math.atan2(fwdZ, fwdX) + (this.rng() - 0.5) * Math.PI * 1.15
          : this.rng() * Math.PI * 2;
        const dist = FISH.spawnMinDist + this.rng() * (FISH.spawnMaxDist - FISH.spawnMinDist);
        const x = sx + Math.cos(a) * dist;
        const z = sz + Math.sin(a) * dist;
        const bp = this.openWorld.sampleBiome(x, z).primary;
        this.spawnFishAt(x, z, bp);
      }
    }

    this.grid.clear();
    for (const f of this.fish) this.grid.insert(f.pos.x, f.pos.y, f.pos.z, f);

    for (const f of this.fish) {
      const sp = getSpecies(f.species);
      const steer = this.steer.set(0, 0, 0);

      if (sp.giant) {
        // Giant leviathans glide in wide serene arcs overhead.
        f.wanderTimer -= dt;
        if (f.wanderTimer <= 0 || f.pos.distanceToSquared(f.wander) < 36) {
          const a = this.time * 0.08 + f.phase;
          const r = 24 + this.rng() * 28;
          const wx = sx + Math.cos(a) * r;
          const wz = sz + Math.sin(a) * r;
          const fl = this.openWorld.heightAt(wx, wz);
          f.wander.set(wx, Math.min(WORLD.ceilingY - 3, fl + sp.altitude[0] + this.rng() * 8), wz);
          f.wanderTimer = 8 + this.rng() * 8;
        }
        this.tmp.subVectors(f.wander, f.pos).normalize();
        steer.addScaledVector(this.tmp, 1.4);
      } else {
        f.wanderTimer -= dt;
        if (f.wanderTimer <= 0 || f.pos.distanceToSquared(f.wander) < 9) {
          this.pickWander(f, sp);
        }
        this.tmp.subVectors(f.wander, f.pos).normalize();
        steer.addScaledVector(this.tmp, 1.15);

        let alignN = 0;
        const align = this.tmp2.set(0, 0, 0);
        const center = this.tmp3.set(0, 0, 0);
        this.grid.forNear(f.pos.x, f.pos.y, f.pos.z, (o) => {
          if (o === f) return;
          const dx = f.pos.x - o.pos.x, dy = f.pos.y - o.pos.y, dz = f.pos.z - o.pos.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > FISH.neighbourRadius * FISH.neighbourRadius) return;
          const sep = FISH.separationRadius * f.scale * sp.shape.length;
          if (d2 < sep * sep && d2 > 1e-6) {
            const inv = 1 / Math.sqrt(d2);
            steer.x += dx * inv * 3; steer.y += dy * inv * 3; steer.z += dz * inv * 3;
          }
          if (sp.schooling && o.species === f.species) {
            align.add(o.vel);
            center.add(o.pos);
            alignN++;
          }
        });
        if (alignN > 0) {
          steer.addScaledVector(align.divideScalar(alignN).normalize(), 1.25);
          steer.addScaledVector(center.divideScalar(alignN).sub(f.pos).normalize(), 0.85);
        }
      }

      // Keep a polite distance from the submarine.
      this.tmp.subVectors(f.pos, this.sub.pos);
      const subD = this.tmp.length();
      if (subD < FISH.subAvoidRadius && subD > 1e-3) {
        steer.addScaledVector(this.tmp.normalize(), 5.5 * (1 - subD / FISH.subAvoidRadius));
      }

      // Keep inside navigable water column and steer gently around landmarks.
      const floor = this.openWorld.heightAt(f.pos.x, f.pos.z) + 1.8;
      if (f.pos.y < floor) steer.y += (floor - f.pos.y) * 2.2;
      if (f.pos.y > WORLD.ceilingY - 3) steer.y -= (f.pos.y - WORLD.ceilingY + 3) * 1.5;

      f.vel.addScaledVector(steer, dt * 2.0);
      clampSpeed(f.vel, sp.speed * 0.35, sp.speed);
      f.pos.addScaledVector(f.vel, dt);
      const minY = this.openWorld.heightAt(f.pos.x, f.pos.z) + 1.2;
      if (f.pos.y < minY) { f.pos.y = minY; f.vel.y = Math.max(0, f.vel.y); }
      if (f.pos.y > WORLD.ceilingY - 1.5) { f.pos.y = WORLD.ceilingY - 1.5; f.vel.y = Math.min(0, f.vel.y); }
    }
  }

  private pickWander(f: Fish, sp: Species): void {
    const roam = sp.schooling ? 26 : 36;
    const x = this.sub.pos.x + (this.rng() - 0.5) * roam * 2;
    const z = this.sub.pos.z + (this.rng() - 0.5) * roam * 2;
    const floor = this.openWorld.heightAt(x, z);
    const y = Math.min(WORLD.ceilingY - 3, floor + sp.altitude[0] + this.rng() * (sp.altitude[1] - sp.altitude[0]));
    f.wander.set(x, y, z);
    f.wanderTimer = 5 + this.rng() * 10;
  }
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clampSpeed(v: Vector3, min: number, max: number): void {
  const l = v.length();
  if (l > max) v.multiplyScalar(max / l);
  else if (l < min && l > 1e-5) v.multiplyScalar(min / l);
}
