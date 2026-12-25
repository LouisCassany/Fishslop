import { BIOME_BLUEPRINTS, getBiome, type BiomeBlueprint, type BiomeId, type CoralKind, type LandmarkKind } from './biomes';
import { WORLD } from './config';
import { createNoise2D, createRng, fbm, hash2, range, type Rng } from './noise';

/**
 * Infinite seamless open-world generator.
 *
 * Uses domain-warped Voronoi cells (~280 m spacing, ~31 s of cruising between
 * neighboring biome centers) so there are NO separate reefs and NO walls — just
 * one continuous ocean whose terrain, palette, flora, landmarks, and sea life
 * morph naturally as you pilot in any direction.
 */

export interface BiomeSite {
  cellX: number;
  cellZ: number;
  x: number;
  z: number;
  biome: BiomeBlueprint;
  seed: number;
  distSq: number;
}

export interface BiomeSample {
  primary: BiomeBlueprint;
  secondary: BiomeBlueprint;
  /** 0 = pure primary, 0.5 = exact border midpoint between primary & secondary. */
  blend: number;
  site: BiomeSite;
  neighborSite: BiomeSite;
}

export interface Collider {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Vertical capsule half-height; 0 means a sphere. */
  h: number;
}

export interface RockPlacement { x: number; y: number; z: number; scale: number; stretch: number; rot: number; seed: number; biomeId: BiomeId }
export interface CoralPlacement { kind: CoralKind; x: number; y: number; z: number; scale: number; rot: number; color: string; biomeId: BiomeId }
export interface KelpPlacement { x: number; y: number; z: number; height: number; phase: number; biomeId: BiomeId }
export interface GrassPlacement { x: number; y: number; z: number; rot: number; scale: number; biomeId: BiomeId }
export interface ColumnPlacement { x: number; y: number; z: number; height: number; radius: number; tilt: number; tiltDir: number; broken: boolean; biomeId: BiomeId }
export interface ArchPlacement { x: number; y: number; z: number; rot: number; span: number; height: number; biomeId: BiomeId; crystal: boolean }
export interface SpirePlacement { x: number; y: number; z: number; height: number; radius: number; tilt: number; rot: number; crystal: boolean; biomeId: BiomeId }
export interface CrystalPlacement { x: number; y: number; z: number; scale: number; hue: number; biomeId: BiomeId }
export interface VentPlacement { x: number; y: number; z: number; height: number; biomeId: BiomeId }
export interface PlazaPlacement { x: number; y: number; z: number; biomeId: BiomeId }

export interface ChunkLayout {
  key: string;
  cx: number;
  cz: number;
  dominantBiome: BiomeBlueprint;
  rocks: RockPlacement[];
  corals: CoralPlacement[];
  kelp: KelpPlacement[];
  seagrass: GrassPlacement[];
  columns: ColumnPlacement[];
  arches: ArchPlacement[];
  spires: SpirePlacement[];
  crystals: CrystalPlacement[];
  vents: VentPlacement[];
  plazas: PlazaPlacement[];
  colliders: Collider[];
}

export interface BiomeDirection {
  biome: BiomeBlueprint;
  x: number;
  z: number;
  dist: number;
  bearingDeg: number;
  cardinal: string;
}

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function bearingToCardinal(deg: number): string {
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return COMPASS_POINTS[idx];
}

function mixSeed(a: number, b: number, worldSeed: number): number {
  let h = (a * 374761393 + b * 668265263 + worldSeed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function biomeForCell(cx: number, cz: number, worldSeed: number): BiomeBlueprint {
  // Spawn cell (0,0) always opens in sunlit Coral Atoll for a luminous first view.
  if (cx === 0 && cz === 0) return BIOME_BLUEPRINTS[0];
  // Guarantee the 8 immediate neighbor cells cover ALL remaining 7 distinct biomes
  // within one ~30s cruise from spawn in any compass direction!
  const ringOrder: readonly BiomeId[] = [
    'biolum-abyss',     // N  (0, -1)
    'kelp-cathedral',   // E  (1, 0)
    'volcanic-caldera', // S  (0, 1)
    'glacial-shelf',    // W  (-1, 0)
    'crystal-grotto',   // NE (1, -1)
    'amber-canyon',     // SE (1, 1)
    'twilight-basin',   // NW (-1, -1)
    'biolum-abyss',     // SW (-1, 1)
  ];
  const ringMap: [number, number][] = [
    [0, -1], [1, 0], [0, 1], [-1, 0],
    [1, -1], [1, 1], [-1, -1], [-1, 1],
  ];
  for (let i = 0; i < ringMap.length; i++) {
    if (ringMap[i][0] === cx && ringMap[i][1] === cz) {
      const shifted = (i + (worldSeed % 7)) % ringOrder.length;
      return getBiome(ringOrder[shifted]);
    }
  }
  const h = hash2(cx * 17 + worldSeed * 0.13, cz * 31 - worldSeed * 0.07);
  return BIOME_BLUEPRINTS[Math.floor(h * BIOME_BLUEPRINTS.length) % BIOME_BLUEPRINTS.length];
}

export class OpenWorld {
  readonly seed: number;
  private readonly noise: (x: number, y: number) => number;
  private readonly detail: (x: number, y: number) => number;
  private readonly ridge: (x: number, y: number) => number;
  private readonly warpX: (x: number, y: number) => number;
  private readonly warpZ: (x: number, y: number) => number;
  private readonly siteCache = new Map<string, BiomeSite>();
  private readonly chunkCache = new Map<string, ChunkLayout>();

  constructor(seed = 4242) {
    this.seed = seed | 0;
    this.noise = createNoise2D(this.seed);
    this.detail = createNoise2D(this.seed + 11);
    this.ridge = createNoise2D(this.seed + 29);
    this.warpX = createNoise2D(this.seed + 71);
    this.warpZ = createNoise2D(this.seed + 137);
  }

  private getSite(cx: number, cz: number): BiomeSite {
    const k = `${cx},${cz}`;
    const hit = this.siteCache.get(k);
    if (hit) return hit;
    const S = WORLD.biomeSpacing;
    const s = mixSeed(cx, cz, this.seed);
    let x = cx * S;
    let z = cz * S;
    if (cx !== 0 || cz !== 0) {
      const jx = ((s & 0xffff) / 65535 - 0.5) * S * 0.34;
      const jz = (((s >>> 16) & 0xffff) / 65535 - 0.5) * S * 0.34;
      x += jx;
      z += jz;
    } else {
      // Anchor spawn biome landmark nicely ahead of the submarine.
      x = 0;
      z = -24;
    }
    const site: BiomeSite = {
      cellX: cx,
      cellZ: cz,
      x,
      z,
      biome: biomeForCell(cx, cz, this.seed),
      seed: s,
      distSq: 0,
    };
    this.siteCache.set(k, site);
    return site;
  }

  /** Fast domain-warped Voronoi lookup returning the closest two biomes and border blend (0..0.5). */
  sampleBiome(x: number, z: number): BiomeSample {
    const S = WORLD.biomeSpacing;
    const wx = x + this.warpX(x * 0.0048, z * 0.0048) * WORLD.biomeWarpAmp;
    const wz = z + this.warpZ(x * 0.0048, z * 0.0048) * WORLD.biomeWarpAmp;
    const baseCx = Math.round(wx / S);
    const baseCz = Math.round(wz / S);

    let best: BiomeSite | null = null;
    let second: BiomeSite | null = null;
    let d1 = Infinity;
    let d2 = Infinity;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const site = this.getSite(baseCx + dx, baseCz + dz);
        const sx = wx - site.x;
        const sz = wz - site.z;
        const distSq = sx * sx + sz * sz;
        if (distSq < d1) {
          d2 = d1;
          second = best;
          d1 = distSq;
          best = site;
        } else if (distSq < d2) {
          d2 = distSq;
          second = site;
        }
      }
    }

    const dist1 = Math.sqrt(d1);
    const dist2 = Math.sqrt(d2);
    const diff = dist2 - dist1;
    // Smooth border blend: 0 deep inside primary, 0.5 exactly on the Voronoi edge.
    const t = Math.max(0, Math.min(1, diff / (WORLD.biomeBlendWidth * 2)));
    const smooth = t * t * (3 - 2 * t);
    const blend = (1 - smooth) * 0.5;
    const primarySite = best!;
    const neighborSite = second ?? primarySite;
    return {
      primary: primarySite.biome,
      secondary: neighborSite.biome,
      blend,
      site: primarySite,
      neighborSite,
    };
  }

  private biomeHeight(bp: BiomeBlueprint, x: number, z: number, siteX: number, siteZ: number): number {
    const rx = x - siteX;
    const rz = z - siteZ;
    const rad = Math.hypot(rx, rz);

    let base = fbm(this.noise, x * bp.noiseFreq, z * bp.noiseFreq, 3) * bp.amp + bp.baseHeight;
    const fine = fbm(this.detail, x * 0.055, z * 0.055, 2) * bp.detailAmp;
    let feature = 0;

    switch (bp.shape) {
      case 'atoll': {
        const ring = Math.exp(-Math.pow((rad - 34) / 14, 2));
        feature = ring * bp.featureDepth - Math.exp(-Math.pow(rad / 20, 2)) * 1.4;
        break;
      }
      case 'trench': {
        const curve = Math.sin(rx * 0.032) * 18;
        const d = Math.abs(rz - curve);
        const chasm = Math.exp(-Math.pow(d / bp.featureWidth, 2));
        const rim = Math.exp(-Math.pow((d - bp.featureWidth * 1.3) / 9, 2));
        feature = -chasm * bp.featureDepth * 0.7 + rim * (bp.featureDepth * 0.75);
        break;
      }
      case 'caldera': {
        const craterRim = Math.exp(-Math.pow((rad - 42) / 12, 2));
        const innerBasin = Math.exp(-Math.pow(rad / 28, 2));
        const mound = Math.exp(-Math.pow(rad / 9, 2));
        feature = craterRim * (bp.featureDepth * 1.45) - innerBasin * (bp.featureDepth * 0.4) + mound * 3.0;
        break;
      }
      case 'valley': {
        const curve = Math.sin(rx * 0.025) * 20;
        const d = Math.abs(rz - curve);
        const slopeUp = Math.min(1, Math.max(0, (d - bp.featureWidth * 0.8) / 34));
        feature = Math.min(1, slopeUp * slopeUp) * bp.featureDepth * 1.5;
        break;
      }
      case 'terraces': {
        base = base * 1.1 + fine * 0.5;
        const step = bp.terraceStep > 0 ? bp.terraceStep : 2.2;
        const stepped = Math.floor(base / step) * step;
        const frac = (base - stepped) / step;
        base = stepped + Math.pow(frac, 4) * step;
        feature = Math.exp(-Math.pow((rad - 38) / 16, 2)) * bp.featureDepth * 0.7;
        break;
      }
      case 'canyon': {
        const curve = Math.sin(rx * 0.03) * 16;
        const d = Math.abs(rz - curve);
        const ch = Math.min(1, Math.max(0, (d - bp.featureWidth * 0.6) / 14));
        const cliff = Math.pow(ch, 1.3) * bp.featureDepth * 1.2;
        const step = 1.7;
        feature = Math.floor(cliff / step) * step + Math.pow((cliff % step) / step, 3) * step;
        break;
      }
      case 'spires': {
        const rn = 1 - Math.abs(this.ridge(x * 0.04, z * 0.04));
        const spikes = Math.pow(Math.max(0, rn - 0.38), 2.3) * 13;
        const clearCenter = Math.min(1, Math.max(0, (rad - 18) / 16));
        feature = spikes * clearCenter;
        break;
      }
      case 'dunes': {
        feature = Math.sin(rx * 0.065 + fbm(this.noise, x * 0.018, z * 0.018, 2) * 2.4) * 1.9;
        break;
      }
    }

    const ripples = bp.rippleAmp > 0
      ? Math.sin(x * 0.45 + z * 0.15 + fbm(this.detail, x * 0.05, z * 0.05, 2) * 4) * bp.rippleAmp
      : 0;

    return Math.max(0.25, base + fine + feature + ripples);
  }

  /** Continuous infinite sea-floor height query — smoothly blends across Voronoi borders. */
  heightAt(x: number, z: number): number {
    const s = this.sampleBiome(x, z);
    const h1 = this.biomeHeight(s.primary, x, z, s.site.x, s.site.z);
    if (s.blend <= 0.002) return h1;
    const h2 = this.biomeHeight(s.secondary, x, z, s.neighborSite.x, s.neighborSite.z);
    return h1 + (h2 - h1) * s.blend;
  }

  /** Returns the nearest distinct neighboring biomes with compass bearing and distance. */
  getNearbyBiomes(x: number, z: number, count = 8): BiomeDirection[] {
    const S = WORLD.biomeSpacing;
    const baseCx = Math.round(x / S);
    const baseCz = Math.round(z / S);
    const bestByBiome = new Map<BiomeId, BiomeDirection>();

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const site = this.getSite(baseCx + dx, baseCz + dz);
        const rx = site.x - x;
        const rz = site.z - z;
        const dist = Math.hypot(rx, rz);
        const bearingDeg = ((Math.atan2(rx, -rz) * 180) / Math.PI + 360) % 360;
        const prev = bestByBiome.get(site.biome.id);
        if (!prev || dist < prev.dist) {
          bestByBiome.set(site.biome.id, {
            biome: site.biome,
            x: site.x,
            z: site.z,
            dist,
            bearingDeg,
            cardinal: bearingToCardinal(bearingDeg),
          });
        }
      }
    }

    return Array.from(bestByBiome.values()).sort((a, b) => a.dist - b.dist).slice(0, count);
  }

  /** Lists Voronoi sites whose center lies inside (or slightly beyond) the given chunk bounds. */
  private sitesInBounds(minX: number, minZ: number, maxX: number, maxZ: number): BiomeSite[] {
    const S = WORLD.biomeSpacing;
    const cMinX = Math.floor((minX - 24) / S);
    const cMaxX = Math.ceil((maxX + 24) / S);
    const cMinZ = Math.floor((minZ - 24) / S);
    const cMaxZ = Math.ceil((maxZ + 24) / S);
    const out: BiomeSite[] = [];
    for (let cz = cMinZ; cz <= cMaxZ; cz++) {
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        const site = this.getSite(cx, cz);
        if (site.x >= minX && site.x < maxX && site.z >= minZ && site.z < maxZ) {
          out.push(site);
        }
      }
    }
    return out;
  }

  /** Deterministic procedural dressing & landmark placement for one 80×80 m chunk. */
  generateChunk(cx: number, cz: number): ChunkLayout {
    const key = `${cx},${cz}`;
    const cached = this.chunkCache.get(key);
    if (cached) return cached;

    const cs = WORLD.chunkSize;
    const minX = cx * cs;
    const minZ = cz * cs;
    const maxX = minX + cs;
    const maxZ = minZ + cs;
    const midX = minX + cs * 0.5;
    const midZ = minZ + cs * 0.5;

    const dominantBiome = this.sampleBiome(midX, midZ).primary;
    const rng = createRng(mixSeed(cx, cz, this.seed ^ 0x51a7));

    const rocks: RockPlacement[] = [];
    const corals: CoralPlacement[] = [];
    const kelp: KelpPlacement[] = [];
    const seagrass: GrassPlacement[] = [];
    const columns: ColumnPlacement[] = [];
    const arches: ArchPlacement[] = [];
    const spires: SpirePlacement[] = [];
    const crystals: CrystalPlacement[] = [];
    const vents: VentPlacement[] = [];
    const plazas: PlazaPlacement[] = [];
    const colliders: Collider[] = [];
    const reserved: { x: number; z: number }[] = [{ x: WORLD.spawn.x, z: WORLD.spawn.z }];

    // 1. Place signature landmarks for any biome center residing in this chunk.
    const sites = this.sitesInBounds(minX, minZ, maxX, maxZ);
    for (const site of sites) {
      const lrng = createRng(site.seed ^ 0x9e3779b9);
      this.placeLandmark(
        site.biome.landmark, site.biome, site.x, site.z, lrng,
        columns, arches, spires, vents, plazas, crystals, colliders,
      );
      reserved.push({ x: site.x, z: site.z });
    }

    const tooClose = (x: number, z: number, r: number) => {
      for (const p of reserved) if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
      return false;
    };

    const pickCount = (avg: number, r: Rng) => {
      const base = Math.floor(avg);
      return base + (r() < avg - base ? 1 : 0);
    };

    // 2. Scatter biome-faithful rocks (deeply sunk so slopes never expose gaps).
    const rockCount = pickCount(dominantBiome.flora.rocksPerChunk, rng);
    for (let i = 0; i < rockCount; i++) {
      const x = range(rng, minX + 4, maxX - 4);
      const z = range(rng, minZ + 4, maxZ - 4);
      if (tooClose(x, z, 11)) continue;
      const bp = this.sampleBiome(x, z).primary;
      const scale = rng() < 0.25 ? range(rng, 3.0, 4.9) : range(rng, 1.1, 2.8);
      const stretch = range(rng, 0.55, 1.05);
      const y = this.heightAt(x, z) - scale * 0.44;
      rocks.push({ x, y, z, scale, stretch, rot: range(rng, 0, Math.PI * 2), seed: Math.floor(rng() * 1e6), biomeId: bp.id });
      if (scale > 1.9) colliders.push({ x, y: y + scale * stretch * 0.35, z, r: scale * 0.85, h: 0 });
    }

    // 3. Corals & sponges clustered naturally around rocks + light scatter.
    const coralBudget = Math.round(dominantBiome.flora.coralsPerChunk);
    for (let i = 0; i < coralBudget; i++) {
      let x: number;
      let z: number;
      if (rocks.length && rng() < 0.65) {
        const rock = rocks[Math.floor(rng() * rocks.length)];
        const a = range(rng, 0, Math.PI * 2);
        const d = rock.scale * range(rng, 0.9, 2.6);
        x = Math.max(minX + 2, Math.min(maxX - 2, rock.x + Math.cos(a) * d));
        z = Math.max(minZ + 2, Math.min(maxZ - 2, rock.z + Math.sin(a) * d));
      } else {
        x = range(rng, minX + 2, maxX - 2);
        z = range(rng, minZ + 2, maxZ - 2);
      }
      if (tooClose(x, z, 5)) continue;
      const bp = this.sampleBiome(x, z).primary;
      const kinds = bp.flora.preferredCorals;
      const palette = bp.flora.corals;
      corals.push({
        kind: kinds[Math.floor(rng() * kinds.length)],
        x,
        y: this.heightAt(x, z) - 0.14,
        z,
        scale: range(rng, 0.7, 1.65),
        rot: range(rng, 0, Math.PI * 2),
        color: palette[Math.floor(rng() * palette.length)],
        biomeId: bp.id,
      });
    }

    // 4. Kelp groves.
    const kelpCount = Math.round(dominantBiome.flora.kelpPerChunk);
    if (kelpCount > 0) {
      const gx = range(rng, minX + 12, maxX - 12);
      const gz = range(rng, minZ + 12, maxZ - 12);
      for (let i = 0; i < kelpCount; i++) {
        const x = Math.max(minX + 2, Math.min(maxX - 2, gx + range(rng, -24, 24)));
        const z = Math.max(minZ + 2, Math.min(maxZ - 2, gz + range(rng, -24, 24)));
        if (tooClose(x, z, 8)) continue;
        const bp = this.sampleBiome(x, z).primary;
        if (bp.flora.kelpPerChunk <= 0) continue;
        kelp.push({
          x, z, y: this.heightAt(x, z) - 0.28,
          height: range(rng, bp.flora.kelpHeight[0], bp.flora.kelpHeight[1]),
          phase: range(rng, 0, Math.PI * 2),
          biomeId: bp.id,
        });
      }
    }

    // 5. Seagrass tufts.
    const grassCount = Math.round(dominantBiome.flora.seagrassPerChunk);
    for (let i = 0; i < grassCount; i++) {
      const x = range(rng, minX + 1, maxX - 1);
      const z = range(rng, minZ + 1, maxZ - 1);
      const bp = this.sampleBiome(x, z).primary;
      seagrass.push({
        x, z, y: this.heightAt(x, z) - 0.08,
        rot: range(rng, 0, Math.PI), scale: range(rng, 0.55, 1.45),
        biomeId: bp.id,
      });
    }

    // 6. Scattered spires / crystal shards.
    const spireCount = pickCount(dominantBiome.flora.spiresPerChunk, rng);
    for (let i = 0; i < spireCount; i++) {
      const x = range(rng, minX + 6, maxX - 6);
      const z = range(rng, minZ + 6, maxZ - 6);
      if (tooClose(x, z, 12)) continue;
      const bp = this.sampleBiome(x, z).primary;
      const h = range(rng, 7, 20);
      const r = range(rng, 0.85, 2.2);
      const isCrystal = bp.id === 'crystal-grotto' ? rng() < 0.78 : bp.id === 'glacial-shelf' ? rng() < 0.55 : rng() < 0.3;
      spires.push({
        x, z, y: this.heightAt(x, z) - 1.6, height: h + 1.0, radius: r,
        tilt: range(rng, -0.22, 0.22), rot: range(rng, 0, Math.PI * 2),
        crystal: isCrystal, biomeId: bp.id,
      });
      colliders.push({ x, y: this.heightAt(x, z) + h * 0.35, z, r: r * 0.9, h: h * 0.4 });
    }

    // 7. Glowing crystal clusters.
    const crystalCount = pickCount(dominantBiome.flora.crystalsPerChunk, rng);
    for (let i = 0; i < crystalCount; i++) {
      const x = range(rng, minX + 4, maxX - 4);
      const z = range(rng, minZ + 4, maxZ - 4);
      const bp = this.sampleBiome(x, z).primary;
      crystals.push({
        x, z, y: this.heightAt(x, z) - 0.45,
        scale: range(rng, 0.7, 2.3),
        hue: range(rng, bp.crystal.hueSpan[0], bp.crystal.hueSpan[1]),
        biomeId: bp.id,
      });
    }

    // 8. Hydrothermal vents.
    const ventCount = pickCount(dominantBiome.flora.ventsPerChunk, rng);
    for (let i = 0; i < ventCount; i++) {
      const x = range(rng, minX + 8, maxX - 8);
      const z = range(rng, minZ + 8, maxZ - 8);
      if (tooClose(x, z, 12)) continue;
      const bp = this.sampleBiome(x, z).primary;
      const h = range(rng, 2.0, 4.4);
      vents.push({ x, z, y: this.heightAt(x, z) - 0.5, height: h, biomeId: bp.id });
    }

    const layout: ChunkLayout = {
      key, cx, cz, dominantBiome,
      rocks, corals, kelp, seagrass, columns, arches, spires, crystals, vents, plazas, colliders,
    };
    this.chunkCache.set(key, layout);
    if (this.chunkCache.size > 48) {
      const oldest = this.chunkCache.keys().next().value;
      if (oldest) this.chunkCache.delete(oldest);
    }
    return layout;
  }

  private placeLandmark(
    kind: LandmarkKind,
    bp: BiomeBlueprint,
    cx: number,
    cz: number,
    rng: Rng,
    columns: ColumnPlacement[],
    arches: ArchPlacement[],
    spires: SpirePlacement[],
    vents: VentPlacement[],
    plazas: PlazaPlacement[],
    crystals: CrystalPlacement[],
    colliders: Collider[],
  ): void {
    const centerY = this.heightAt(cx, cz);

    if (kind === 'ruins') {
      plazas.push({ x: cx, y: centerY + 0.12, z: cz, biomeId: bp.id });
      const ringCount = 10;
      for (let i = 0; i < ringCount; i++) {
        const a = (i / ringCount) * Math.PI * 2 + range(rng, -0.05, 0.05);
        const x = cx + Math.cos(a) * 15;
        const z = cz + Math.sin(a) * 15;
        const broken = rng() < 0.45;
        const h = broken ? range(rng, 3.8, 7.5) : range(rng, 10, 13.5);
        const y = this.heightAt(x, z) - 0.8;
        columns.push({ x, z, y, height: h, radius: 0.85, tilt: rng() < 0.3 ? range(rng, 0.05, 0.2) : 0, tiltDir: range(rng, 0, Math.PI * 2), broken, biomeId: bp.id });
        colliders.push({ x, y: y + h / 2, z, r: 1.1, h: h / 2 });
      }
      const rot = range(rng, -0.4, 0.4);
      arches.push({ x: cx, y: centerY - 2.0, z: cz, rot, span: 9.5, height: 13, biomeId: bp.id, crystal: false });
      for (const side of [-1, 1]) {
        const px = cx + Math.cos(rot) * side * 4.75;
        const pz = cz - Math.sin(rot) * side * 4.75;
        colliders.push({ x: px, y: centerY + 5, z: pz, r: 1.5, h: 6 });
      }
    } else if (kind === 'monoliths') {
      const ringCount = 8;
      for (let i = 0; i < ringCount; i++) {
        const a = (i / ringCount) * Math.PI * 2 + range(rng, -0.1, 0.1);
        const dist = range(rng, 12, 19);
        const x = cx + Math.cos(a) * dist;
        const z = cz + Math.sin(a) * dist;
        const h = range(rng, 12, 24);
        const r = range(rng, 1.0, 2.0);
        spires.push({ x, z, y: this.heightAt(x, z) - 1.6, height: h + 1.0, radius: r, tilt: range(rng, -0.14, 0.14), rot: range(rng, 0, Math.PI), crystal: i % 2 === 0, biomeId: bp.id });
        colliders.push({ x, y: this.heightAt(x, z) + h * 0.4, z, r: r * 0.9, h: h * 0.45 });
      }
    } else if (kind === 'chimneys') {
      const count = 8;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + range(rng, -0.2, 0.2);
        const dist = range(rng, 8, 22);
        const x = cx + Math.cos(a) * dist;
        const z = cz + Math.sin(a) * dist;
        const h = range(rng, 5.5, 14.5);
        vents.push({ x, z, y: this.heightAt(x, z) - 0.8, height: h, biomeId: bp.id });
        colliders.push({ x, y: this.heightAt(x, z) + h * 0.4, z, r: 1.4, h: h * 0.45 });
      }
    } else if (kind === 'crystal-cathedral') {
      plazas.push({ x: cx, y: centerY + 0.12, z: cz, biomeId: bp.id });
      const ringCount = 9;
      for (let i = 0; i < ringCount; i++) {
        const a = (i / ringCount) * Math.PI * 2;
        const x = cx + Math.cos(a) * range(rng, 11, 17);
        const z = cz + Math.sin(a) * range(rng, 11, 17);
        const h = range(rng, 9, 22);
        const r = range(rng, 0.9, 1.9);
        spires.push({ x, z, y: this.heightAt(x, z) - 1.5, height: h + 1.0, radius: r, tilt: range(rng, -0.26, 0.26), rot: range(rng, 0, Math.PI * 2), crystal: true, biomeId: bp.id });
        colliders.push({ x, y: this.heightAt(x, z) + h * 0.4, z, r: r * 0.9, h: h * 0.4 });
      }
      arches.push({ x: cx, y: centerY - 2.0, z: cz, rot: range(rng, -0.6, 0.6), span: 11, height: 15, biomeId: bp.id, crystal: true });
    } else {
      // ice-arches, canyon-arch, dome-sanctuary, kelp-nave
      const count = kind === 'ice-arches' || kind === 'dome-sanctuary' ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const a = i === 0 ? 0 : range(rng, 0, Math.PI * 2);
        const dist = i === 0 ? 0 : 20;
        const x = cx + Math.cos(a) * dist;
        const z = cz + Math.sin(a) * dist;
        const span = range(rng, 10, 16);
        const height = range(rng, 12, 18);
        const rot = range(rng, 0, Math.PI);
        const y = this.heightAt(x, z) - 2.4;
        arches.push({ x, y, z, rot, span, height: height + 1.5, biomeId: bp.id, crystal: false });
        for (const side of [-1, 1]) {
          const px = x + Math.cos(rot) * side * span * 0.5;
          const pz = z - Math.sin(rot) * side * span * 0.5;
          colliders.push({ x: px, y: y + height / 2, z: pz, r: 1.8, h: height / 2 });
        }
      }
    }

    // Ring of glowing crystals around every biome heart so it shines through the fog as a beacon.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + range(rng, -0.2, 0.2);
      const x = cx + Math.cos(a) * range(rng, 5, 11);
      const z = cz + Math.sin(a) * range(rng, 5, 11);
      crystals.push({
        x, z, y: this.heightAt(x, z) - 0.45,
        scale: range(rng, 0.9, 2.4),
        hue: range(rng, bp.crystal.hueSpan[0], bp.crystal.hueSpan[1]),
        biomeId: bp.id,
      });
    }
  }
}
