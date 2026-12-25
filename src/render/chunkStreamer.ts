import {
  BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide,
  ExtrudeGeometry, FrontSide, Group, IcosahedronGeometry, InstancedMesh, Material, Mesh, MeshStandardMaterial, Object3D,
  OctahedronGeometry, PlaneGeometry, PointLight, Shape, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getBiome, type BiomeBlueprint, type BiomeId, type CoralKind } from '../core/biomes';
import { WORLD } from '../core/config';
import { createNoise2D, createRng, range, type Rng } from '../core/noise';
import type { ChunkLayout, Collider, OpenWorld, VentPlacement } from '../core/openWorld';
import { applyWorldFx } from './shared';
import { kelpTexture, mosaicTexture, seaFanTexture } from './textures';

/**
 * Infinite chunk-streaming procedural prop renderer.
 * Maintains a 3×3 grid of 80×80 m chunks around the submarine, building at most
 * one new chunk per frame while cruising so biome transitions never stutter.
 */

function ensureAttrs(g: BufferGeometry): BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  if (!geo.attributes.uv) geo.setAttribute('uv', new BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  if (!geo.attributes.normal) geo.computeVertexNormals();
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) geo.deleteAttribute(k);
  return geo;
}

function heightUv(g: BufferGeometry): BufferGeometry {
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const pos = g.attributes.position;
  const uv = g.attributes.uv as BufferAttribute;
  const h = Math.max(1e-3, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) uv.setY(i, (pos.getY(i) - bb.min.y) / h);
  return g;
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts.map(ensureAttrs), false);
  if (!g) throw new Error('E_MERGE_GEOMETRY');
  return g;
}

function rockGeometry(seed: number, lowDetail: boolean): BufferGeometry {
  const g = mergeVertices(new IcosahedronGeometry(1, lowDetail ? 2 : 3).deleteAttribute('normal').deleteAttribute('uv'));
  const noise = createNoise2D(seed);
  const pos = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = noise(v.x * 1.3 + v.y, v.z * 1.3 - v.y) * 0.28 + noise(v.x * 3.1, v.z * 3.1 + v.y * 2) * 0.1;
    v.multiplyScalar(1 + n);
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.3;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // Neutral grayscale vertex shading so per-biome rock materials tint them richly!
  const colors = new Float32Array(pos.count * 3);
  const nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const up = nrm.getY(i);
    const n = noise(pos.getX(i) * 4, pos.getZ(i) * 4);
    const shade = Math.max(0.45, Math.min(1.0, 0.72 + up * 0.24 + n * 0.1));
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  return g;
}

function branchCoral(rng: Rng, lowDetail: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const radSegs = lowDetail ? 4 : 6;
  const grow = (base: Vector3, dir: Vector3, len: number, r: number, depth: number) => {
    const g = new CylinderGeometry(r * 0.7, r, len, radSegs, 1);
    g.translate(0, len / 2, 0);
    const o = new Object3D();
    o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
    o.position.copy(base);
    o.updateMatrix();
    g.applyMatrix4(o.matrix);
    parts.push(g);
    const tip = base.clone().addScaledVector(dir.clone().normalize(), len);
    if (depth <= 0) {
      const cap = new SphereGeometry(r * 0.75, lowDetail ? 4 : 6, lowDetail ? 3 : 4);
      cap.translate(tip.x, tip.y, tip.z);
      parts.push(cap);
      return;
    }
    const kids = depth > 2 ? 3 : 2;
    for (let k = 0; k < kids; k++) {
      const nd = dir.clone().normalize().add(new Vector3(range(rng, -0.8, 0.8), range(rng, 0.1, 0.6), range(rng, -0.8, 0.8))).normalize();
      grow(tip, nd, len * range(rng, 0.62, 0.8), r * 0.72, depth - 1);
    }
  };
  grow(new Vector3(0, 0, 0), new Vector3(0, 1, 0), 0.55, 0.12, lowDetail ? 3 : 4);
  return heightUv(merge(parts));
}

function brainCoral(seed: number, lowDetail: boolean): BufferGeometry {
  const g = new SphereGeometry(0.7, lowDetail ? 14 : 28, lowDetail ? 8 : 18, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const noise = createNoise2D(seed);
  const pos = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const warp = noise(v.x * 2.5, v.z * 2.5) * 3;
    const ridge = Math.abs(Math.sin(v.x * 9 + warp) * Math.cos(v.z * 9 - warp * 0.7));
    v.multiplyScalar(1 + ridge * 0.07);
    v.y *= 0.78;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.translate(0, -0.12, 0);
  return heightUv(ensureAttrs(g));
}

function tubeSponge(rng: Rng, lowDetail: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const n = Math.floor(range(rng, 3, lowDetail ? 5 : 6));
  for (let i = 0; i < n; i++) {
    const h = range(rng, 0.6, 1.6);
    const r = range(rng, 0.1, 0.18);
    const g = new CylinderGeometry(r * 1.15, r, h, lowDetail ? 6 : 10, lowDetail ? 1 : 2, true);
    g.translate(range(rng, -0.25, 0.25), h / 2, range(rng, -0.25, 0.25));
    parts.push(g);
  }
  return heightUv(merge(parts));
}

function anemone(rng: Rng, lowDetail: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const base = new CylinderGeometry(0.28, 0.34, 0.25, lowDetail ? 7 : 12);
  base.translate(0, 0.12, 0);
  parts.push(base);
  const count = lowDetail ? 14 : 26;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + range(rng, -0.1, 0.1);
    const rr = range(rng, 0.05, 0.26);
    const len = range(rng, 0.35, 0.6);
    const t = new ConeGeometry(0.025, len, 4, lowDetail ? 1 : 2);
    t.translate(0, len / 2, 0);
    const o = new Object3D();
    o.position.set(Math.cos(a) * rr, 0.24, Math.sin(a) * rr);
    o.rotation.set(Math.sin(a) * 0.5 * rr * 3, 0, -Math.cos(a) * 0.5 * rr * 3);
    o.updateMatrix();
    t.applyMatrix4(o.matrix);
    parts.push(t);
  }
  return heightUv(merge(parts));
}

function plateCoral(rng: Rng, lowDetail: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const stem = new CylinderGeometry(0.08, 0.14, 0.5, 6);
  stem.translate(0, 0.25, 0);
  parts.push(stem);
  const layers = Math.floor(range(rng, 2, 4));
  for (let i = 0; i < layers; i++) {
    const r = range(rng, 0.5, 0.95) * (1 - i * 0.18);
    const g = new CylinderGeometry(r, r * 0.8, 0.07, lowDetail ? 9 : 16);
    g.translate(range(rng, -0.15, 0.15), 0.45 + i * 0.28, range(rng, -0.15, 0.15));
    parts.push(g);
  }
  return heightUv(merge(parts));
}

function fanGeometry(lowDetail: boolean): BufferGeometry {
  const g = new PlaneGeometry(1.6, 1.6, lowDetail ? 2 : 5, lowDetail ? 2 : 5);
  g.translate(0, 0.8, 0);
  return ensureAttrs(g);
}

function fluteColumn(height: number, radius: number, broken: boolean, rng: Rng, lowDetail: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const shaft = new CylinderGeometry(radius * 0.92, radius, height, lowDetail ? 12 : 20, Math.max(2, Math.round(height * 0.4)));
  const pos = shaft.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const a = Math.atan2(z, x);
    const k = 1 - Math.pow(Math.abs(Math.cos(a * 10)), 3) * 0.06;
    let yy = y;
    if (broken && y > height / 2 - 0.01) yy = y - range(rng, 0, 0.9);
    pos.setXYZ(i, x * k, yy, z * k);
  }
  shaft.computeVertexNormals();
  shaft.translate(0, height / 2 + 0.5, 0);
  parts.push(shaft);
  const plinth = new BoxGeometry(radius * 2.6, 0.5, radius * 2.6);
  plinth.translate(0, 0.25, 0);
  parts.push(plinth);
  if (!broken) {
    const cap = new BoxGeometry(radius * 2.5, 0.45, radius * 2.5);
    cap.translate(0, height + 0.72, 0);
    parts.push(cap);
    const ring = new CylinderGeometry(radius * 1.15, radius * 0.95, 0.3, lowDetail ? 12 : 18);
    ring.translate(0, height + 0.36, 0);
    parts.push(ring);
  }
  return merge(parts);
}

function buildSpireGeometry(): BufferGeometry {
  const sides = 6;
  const shaft = new CylinderGeometry(0.52, 1.0, 0.78, sides, 1);
  shaft.translate(0, 0.39, 0);
  const tip = new ConeGeometry(0.52, 0.22, sides, 1);
  tip.translate(0, 0.89, 0);
  const g = merge([shaft, tip]);
  g.computeVertexNormals();
  return g;
}

interface BiomeMats {
  rock: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  crystal: MeshStandardMaterial;
  kelp: MeshStandardMaterial;
  grass: MeshStandardMaterial;
  plaza: MeshStandardMaterial;
  corals: Record<CoralKind, MeshStandardMaterial>;
}

interface LoadedChunk {
  key: string;
  group: Group;
  layout: ChunkLayout;
  ownedGeos: BufferGeometry[];
  lights: PointLight[];
}

export class ChunkStreamer {
  readonly group = new Group();
  private openWorld: OpenWorld;
  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly mats = new Map<BiomeId, BiomeMats>();

  // Shared reusable procedural geometries (zero per-chunk regeneration!).
  private readonly rockGeos: BufferGeometry[];
  private readonly coralGeos: Record<CoralKind, BufferGeometry>;
  private readonly kelpGeo: BufferGeometry;
  private readonly grassGeo: BufferGeometry;
  private readonly spireGeo: BufferGeometry;
  private readonly crystalGeo: BufferGeometry;
  private readonly ventGeo: BufferGeometry;
  private readonly plazaGeo: BufferGeometry;
  private readonly fanTex = seaFanTexture();
  private readonly kelpTex = kelpTexture();
  private readonly mosaicTex = mosaicTexture();

  private activeColliders: Collider[] = [];
  private activeVents: VentPlacement[] = [];
  private lastCenterKey = '';
  private buildQueue: { cx: number; cz: number; distSq: number }[] = [];
  private readonly d = new Object3D();
  private readonly col = new Color();

  constructor(openWorld: OpenWorld, private readonly shadows: boolean, private readonly lowDetail: boolean) {
    this.openWorld = openWorld;
    const rng = createRng(991);

    this.rockGeos = [0, 1, 2, 3].map((i) => rockGeometry(100 + i, lowDetail));
    this.coralGeos = {
      branch: branchCoral(rng, lowDetail),
      brain: brainCoral(301, lowDetail),
      tube: tubeSponge(rng, lowDetail),
      anemone: anemone(rng, lowDetail),
      plate: plateCoral(rng, lowDetail),
      fan: fanGeometry(lowDetail),
    };
    this.kelpGeo = new PlaneGeometry(1.18, 1, 1, lowDetail ? 7 : 20);
    this.kelpGeo.translate(0, 0.5, 0);

    const blades: BufferGeometry[] = [];
    const bladeCount = lowDetail ? 4 : 6;
    for (let b = 0; b < bladeCount; b++) {
      const h = range(rng, 0.5, 1.15);
      const g = new PlaneGeometry(0.08, h, 1, lowDetail ? 2 : 3);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - ((p.getY(i) + h / 2) / h) * 0.85));
      g.translate(range(rng, -0.2, 0.2), h / 2, range(rng, -0.2, 0.2));
      g.rotateY(range(rng, 0, Math.PI));
      blades.push(g);
    }
    this.grassGeo = heightUv(merge(blades));
    this.spireGeo = buildSpireGeometry();
    this.crystalGeo = new OctahedronGeometry(0.5, 0);
    this.crystalGeo.scale(0.52, 2.0, 0.52);
    this.ventGeo = new CylinderGeometry(0.32, 1.08, 1, lowDetail ? 8 : 12, 2, true);
    this.ventGeo.translate(0, 0.5, 0);
    this.plazaGeo = new CircleGeometry(11, lowDetail ? 24 : 48);
  }

  get colliders(): readonly Collider[] {
    return this.activeColliders;
  }

  get vents(): readonly VentPlacement[] {
    return this.activeVents;
  }

  private getMaterials(bp: BiomeBlueprint): BiomeMats {
    let m = this.mats.get(bp.id);
    if (m) return m;
    const coralBase = (kind: CoralKind) => applyWorldFx(
      new MeshStandardMaterial({
        roughness: kind === 'brain' ? 0.82 : 0.6,
        side: kind === 'fan' || kind === 'tube' ? DoubleSide : FrontSide,
        alphaMap: kind === 'fan' ? this.fanTex : null,
        alphaTest: kind === 'fan' ? 0.4 : 0,
      }),
      { sway: kind === 'anemone' ? 0.14 : kind === 'fan' ? 0.12 : 0, nightGlow: bp.flora.nightGlow, nearFade: true, key: `${bp.id}-${kind}` },
    );
    m = {
      rock: applyWorldFx(new MeshStandardMaterial({ color: bp.rock.base, vertexColors: true, roughness: bp.rock.roughness }), { key: `rock-${bp.id}` }),
      stone: applyWorldFx(new MeshStandardMaterial({ color: bp.stone.base, roughness: bp.stone.roughness }), { key: `stone-${bp.id}` }),
      crystal: new MeshStandardMaterial({
        color: bp.crystal.color,
        emissive: new Color(bp.crystal.emissive),
        emissiveIntensity: 1.45,
        roughness: 0.18,
        metalness: 0.14,
      }),
      kelp: applyWorldFx(
        new MeshStandardMaterial({
          color: bp.flora.kelpColor,
          roughness: 0.72,
          side: DoubleSide,
          alphaMap: this.kelpTex,
          alphaTest: 0.5,
          emissive: new Color(bp.flora.kelpEmissive),
        }),
        { sway: 1.85, nightGlow: bp.flora.nightGlow * 0.4, nearFade: true, key: `kelp-${bp.id}` },
      ),
      grass: applyWorldFx(
        new MeshStandardMaterial({ color: bp.flora.grassColor, roughness: 0.8, side: DoubleSide }),
        { sway: 0.28, nightGlow: bp.flora.nightGlow * 0.25, key: `grass-${bp.id}` },
      ),
      plaza: applyWorldFx(new MeshStandardMaterial({ map: this.mosaicTex, color: bp.stone.base, roughness: 0.75 }), { key: `plaza-${bp.id}` }),
      corals: {
        branch: coralBase('branch'),
        brain: coralBase('brain'),
        tube: coralBase('tube'),
        anemone: coralBase('anemone'),
        plate: coralBase('plate'),
        fan: coralBase('fan'),
      },
    };
    this.mats.set(bp.id, m);
    return m;
  }

  /** Resets all loaded chunks for a new open-world seed and eagerly builds the spawn neighborhood. */
  reset(openWorld: OpenWorld, x: number, z: number): void {
    this.openWorld = openWorld;
    for (const ch of this.loaded.values()) this.disposeChunk(ch);
    this.loaded.clear();
    this.buildQueue = [];
    this.lastCenterKey = '';
    this.update(x, z, 0, 0, true);
  }

  private disposeChunk(ch: LoadedChunk): void {
    this.group.remove(ch.group);
    for (const g of ch.ownedGeos) g.dispose();
  }

  private rebuildActiveLists(): void {
    const cols: Collider[] = [];
    const vs: VentPlacement[] = [];
    for (const ch of this.loaded.values()) {
      for (const c of ch.layout.colliders) cols.push(c);
      for (const v of ch.layout.vents) vs.push(v);
    }
    this.activeColliders = cols;
    this.activeVents = vs;
  }

  /** Ensures chunks within `chunkRadius` are loaded; builds max 1 chunk per frame unless `eager`. */
  update(x: number, z: number, time: number, night: number, eager = false): void {
    const cs = WORLD.chunkSize;
    const ccx = Math.floor(x / cs);
    const ccz = Math.floor(z / cs);
    const centerKey = `${ccx},${ccz}`;
    const R = WORLD.chunkRadius;

    if (centerKey !== this.lastCenterKey || eager) {
      this.lastCenterKey = centerKey;
      const keep = new Set<string>();
      const needed: { cx: number; cz: number; distSq: number }[] = [];
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) {
          const cx = ccx + dx;
          const cz = ccz + dz;
          const k = `${cx},${cz}`;
          keep.add(k);
          if (!this.loaded.has(k)) {
            needed.push({ cx, cz, distSq: dx * dx + dz * dz });
          }
        }
      }
      // Evict far chunks.
      let changed = false;
      for (const [k, ch] of this.loaded) {
        if (!keep.has(k)) {
          this.disposeChunk(ch);
          this.loaded.delete(k);
          changed = true;
        }
      }
      needed.sort((a, b) => a.distSq - b.distSq);
      this.buildQueue = needed;
      if (changed) this.rebuildActiveLists();
    }

    let built = false;
    while (this.buildQueue.length > 0 && (eager || !built)) {
      const next = this.buildQueue.shift()!;
      const k = `${next.cx},${next.cz}`;
      if (this.loaded.has(k)) continue;
      const chunk = this.buildChunk(next.cx, next.cz);
      this.loaded.set(k, chunk);
      this.group.add(chunk.group);
      built = true;
    }
    if (built) this.rebuildActiveLists();

    // Gently pulse crystal materials & landmark lights across loaded biomes.
    const pulse = 1.2 + Math.sin(time * 1.3) * 0.25 + night * 1.1;
    for (const m of this.mats.values()) {
      m.crystal.emissiveIntensity = pulse;
    }
    const lightPulse = 26 + night * 46 + Math.sin(time * 1.3) * 5;
    for (const ch of this.loaded.values()) {
      for (const l of ch.lights) l.intensity = lightPulse;
    }
  }

  private buildChunk(cx: number, cz: number): LoadedChunk {
    const layout = this.openWorld.generateChunk(cx, cz);
    const bp = layout.dominantBiome;
    const mats = this.getMaterials(bp);
    const g = new Group();
    const ownedGeos: BufferGeometry[] = [];
    const lights: PointLight[] = [];
    const d = this.d;
    const col = this.col;
    const rng = createRng((cx * 73856093) ^ (cz * 19349663) ^ this.openWorld.seed);

    // Rocks (shared 4 shapes, instanced per shape)
    this.rockGeos.forEach((geo, shape) => {
      const mine = layout.rocks.filter((r) => r.seed % 4 === shape);
      if (!mine.length) return;
      const mesh = new InstancedMesh(geo, mats.rock, mine.length);
      mine.forEach((r, i) => {
        d.position.set(r.x, r.y, r.z);
        d.rotation.set(0, r.rot, 0);
        d.scale.set(r.scale, r.scale * r.stretch, r.scale * range(rng, 0.82, 1.18));
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
      });
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = this.shadows;
      g.add(mesh);
    });

    // Corals / sponges / anemones grouped by kind
    const coralByKind = new Map<CoralKind, typeof layout.corals>();
    for (const c of layout.corals) {
      let list = coralByKind.get(c.kind);
      if (!list) { list = []; coralByKind.set(c.kind, list); }
      list.push(c);
    }
    for (const [kind, list] of coralByKind) {
      const mesh = new InstancedMesh(this.coralGeos[kind], mats.corals[kind], list.length);
      list.forEach((c, i) => {
        d.position.set(c.x, c.y, c.z);
        d.rotation.set(0, c.rot, 0);
        const s = c.scale * (kind === 'fan' ? 1.3 : 1);
        d.scale.set(s, s, s);
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
        col.set(c.color);
        mesh.setColorAt(i, col);
      });
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = this.shadows;
      g.add(mesh);
    }

    // Kelp groves
    if (layout.kelp.length) {
      const kelp = new InstancedMesh(this.kelpGeo, mats.kelp, layout.kelp.length);
      const tint = new Color(bp.flora.kelpTint);
      layout.kelp.forEach((k, i) => {
        d.position.set(k.x, k.y, k.z);
        d.rotation.set(0, k.phase, 0);
        d.scale.set(range(rng, 0.85, 1.45), k.height, 1);
        d.updateMatrix();
        kelp.setMatrixAt(i, d.matrix);
        kelp.setColorAt(i, col.set('#ffffff').lerp(tint, range(rng, 0, 0.65)));
      });
      kelp.castShadow = this.shadows;
      g.add(kelp);
    }

    // Seagrass tufts
    if (layout.seagrass.length) {
      const grass = new InstancedMesh(this.grassGeo, mats.grass, layout.seagrass.length);
      const tint = new Color(bp.flora.grassTint);
      layout.seagrass.forEach((s, i) => {
        d.position.set(s.x, s.y, s.z);
        d.rotation.set(0, s.rot, 0);
        d.scale.setScalar(s.scale);
        d.updateMatrix();
        grass.setMatrixAt(i, d.matrix);
        grass.setColorAt(i, col.set('#ffffff').lerp(tint, range(rng, 0, 0.55)));
      });
      g.add(grass);
    }

    // Columns (ruins)
    for (const c of layout.columns) {
      const cg = fluteColumn(c.height, c.radius, c.broken, rng, this.lowDetail);
      ownedGeos.push(cg);
      const m = new Mesh(cg, this.getMaterials(getBiome(c.biomeId)).stone);
      m.position.set(c.x, c.y, c.z);
      m.rotation.set(Math.cos(c.tiltDir) * c.tilt, 0, Math.sin(c.tiltDir) * c.tilt);
      m.castShadow = this.shadows;
      m.receiveShadow = this.shadows;
      g.add(m);
    }

    // Arches
    for (const a of layout.arches) {
      const archShape = new Shape();
      const half = a.span / 2 + 1.25;
      archShape.moveTo(-half, 0);
      archShape.lineTo(-half, a.height - half * 0.25);
      archShape.absarc(0, a.height - half * 0.25, half, Math.PI, 0, true);
      archShape.lineTo(half, 0);
      archShape.lineTo(half - 2.3, 0);
      archShape.lineTo(half - 2.3, a.height - half * 0.25);
      archShape.absarc(0, a.height - half * 0.25, half - 2.3, 0, Math.PI, false);
      archShape.lineTo(-half + 2.3, 0);
      archShape.closePath();
      const ag = new ExtrudeGeometry(archShape, {
        depth: 2.2, bevelEnabled: !this.lowDetail, bevelSize: 0.15, bevelThickness: 0.15, bevelSegments: 1, curveSegments: this.lowDetail ? 16 : 24,
      });
      ag.translate(0, 0, -1.1);
      ownedGeos.push(ag);
      const bm = this.getMaterials(getBiome(a.biomeId));
      const mesh = new Mesh(ag, a.crystal ? bm.crystal : bm.stone);
      mesh.position.set(a.x, a.y, a.z);
      mesh.rotation.y = a.rot;
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = this.shadows;
      g.add(mesh);
    }

    // Faceted spires & crystal monoliths
    for (const s of layout.spires) {
      const bm = this.getMaterials(getBiome(s.biomeId));
      const m = new Mesh(this.spireGeo, s.crystal ? bm.crystal : bm.stone);
      m.position.set(s.x, s.y, s.z);
      m.rotation.set(s.tilt, s.rot, s.tilt * 0.5);
      m.scale.set(s.radius, s.height, s.radius * 0.86);
      m.castShadow = this.shadows;
      m.receiveShadow = this.shadows;
      g.add(m);
    }

    // Mosaic plazas
    for (const p of layout.plazas) {
      const bm = this.getMaterials(getBiome(p.biomeId));
      const plaza = new Mesh(this.plazaGeo, bm.plaza);
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.set(p.x, p.y, p.z);
      plaza.receiveShadow = this.shadows;
      g.add(plaza);
    }

    // Glowing crystal clusters
    if (layout.crystals.length) {
      const crystals = new InstancedMesh(this.crystalGeo, mats.crystal, layout.crystals.length);
      layout.crystals.forEach((c, i) => {
        d.position.set(c.x, c.y + c.scale * 0.52, c.z);
        d.rotation.set(range(rng, -0.35, 0.35), range(rng, 0, 3), range(rng, -0.35, 0.35));
        d.scale.setScalar(c.scale);
        d.updateMatrix();
        crystals.setMatrixAt(i, d.matrix);
        crystals.setColorAt(i, col.setHSL(c.hue, 0.82, 0.68));
      });
      g.add(crystals);
    }

    // Soft landmark beacon light (only on chunks that hold a major arch / plaza / chimney ring).
    if (layout.arches.length > 0 || layout.plazas.length > 0 || layout.vents.length >= 4) {
      const lx = layout.arches[0]?.x ?? layout.plazas[0]?.x ?? layout.vents[0].x;
      const lz = layout.arches[0]?.z ?? layout.plazas[0]?.z ?? layout.vents[0].z;
      const ly = (layout.arches[0]?.y ?? layout.plazas[0]?.y ?? layout.vents[0].y) + 5;
      const light = new PointLight(bp.crystal.lightColor, 34, 42, 1.5);
      light.position.set(lx, ly, lz);
      lights.push(light);
      g.add(light);
    }

    // Hydrothermal vents / volcanic chimneys
    for (const v of layout.vents) {
      const bm = this.getMaterials(getBiome(v.biomeId));
      const m = new Mesh<BufferGeometry, Material>(this.ventGeo, bm.stone);
      m.position.set(v.x, v.y, v.z);
      m.scale.set(1 + v.height * 0.08, v.height, 1 + v.height * 0.08);
      m.castShadow = this.shadows;
      m.receiveShadow = this.shadows;
      g.add(m);
    }

    return { key: layout.key, group: g, layout, ownedGeos, lights };
  }
}
