import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, LineBasicMaterial,
  LineSegments, Mesh, Points, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { BiomeBlueprint } from '../core/biomes';
import { WORLD } from '../core/config';
import { createRng, range } from '../core/noise';
import type { VentPlacement } from '../core/openWorld';
import type { Sim } from '../core/sim';
import { globalUniforms } from './shared';
import { dotTexture } from './textures';

/**
 * Pure exploration atmospheric effects:
 * - Submarine prop wash bubbles
 * - Rising bubble plumes from active streamed hydrothermal vents
 * - Ambient pulsing jellyfish that recycle infinitely around the sub and tint to the local biome
 */
export class Effects {
  readonly group = new Group();
  private readonly bubbles: Points;
  private readonly bubblePos: Float32Array;
  private readonly bubbleLife: Float32Array;
  private readonly bubbleVel: Float32Array;
  private bubbleCursor = 0;
  private readonly jellies: {
    root: Group;
    bell: Mesh;
    bellMat: ShaderMaterial;
    tentacles: LineSegments;
    tentMat: LineBasicMaterial;
    base: Vector3;
    phase: number;
    drift: Vector3;
    targetColor: Color;
  }[] = [];
  private ventTimer = 0;
  private readonly behind = new Vector3();

  constructor(lowDetail = false) {
    const n = lowDetail ? 220 : 620;
    this.bubblePos = new Float32Array(n * 3).fill(-999);
    this.bubbleLife = new Float32Array(n);
    this.bubbleVel = new Float32Array(n);
    const bgeo = new BufferGeometry();
    bgeo.setAttribute('position', new BufferAttribute(this.bubblePos, 3).setUsage(DynamicDrawUsage));
    bgeo.setAttribute('aLife', new BufferAttribute(this.bubbleLife, 1).setUsage(DynamicDrawUsage));
    this.bubbles = new Points(bgeo, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMap: { value: dotTexture() }, uScale: { value: 500 } },
      vertexShader: /* glsl */ `
        attribute float aLife; uniform float uScale; varying float vLife;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = uScale * (0.06 + (1.0 - aLife) * 0.08) / max(-mv.z, 0.1);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying float vLife;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float ring = smoothstep(0.5, 0.38, d) * (0.35 + smoothstep(0.25, 0.45, d) * 0.9);
          float hl = smoothstep(0.14, 0.0, length(c - vec2(-0.14, -0.14)));
          float a = (ring + hl) * clamp(vLife * 3.0, 0.0, 1.0) * 0.7;
          gl_FragColor = vec4(vec3(0.85, 0.97, 1.0) * a, a);
        }`,
    }));
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 7;
    this.group.add(this.bubbles);

    const rng = createRng(404);
    const bellGeo = new SphereGeometry(0.7, lowDetail ? 14 : 26, lowDetail ? 8 : 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const jellyBase = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { uNight: globalUniforms.uNight, uTime: globalUniforms.uTime, uColor: { value: new Color('#ff8fe0') } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          vY = position.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = normalize(-mv.xyz);
          vN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight; uniform float uTime; uniform vec3 uColor;
        varying vec3 vN; varying vec3 vV; varying float vY;
        void main() {
          float rim = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 1.8);
          float veins = 0.7 + 0.3 * sin(atan(vN.x, vN.z) * 16.0);
          float a = (rim * 0.8 + 0.14) * veins * (0.55 + uNight * 0.8);
          gl_FragColor = vec4(uColor * a, a);
        }`,
    });

    const jellyCount = lowDetail ? 6 : 11;
    for (let i = 0; i < jellyCount; i++) {
      const root = new Group();
      const bellMat = jellyBase.clone();
      bellMat.uniforms.uNight = globalUniforms.uNight;
      bellMat.uniforms.uTime = globalUniforms.uTime;
      const bell = new Mesh(bellGeo, bellMat);
      const segs: number[] = [];
      const strands = 9;
      for (let s = 0; s < strands; s++) {
        const a = (s / strands) * Math.PI * 2;
        const r = 0.45;
        const len = range(rng, 1.6, 3.2);
        for (let k = 0; k < 7; k++) {
          const y0 = -(k / 7) * len;
          const y1 = -((k + 1) / 7) * len;
          segs.push(Math.cos(a) * r * (1 - k * 0.07), y0, Math.sin(a) * r * (1 - k * 0.07));
          segs.push(Math.cos(a) * r * (1 - (k + 1) * 0.07), y1, Math.sin(a) * r * (1 - (k + 1) * 0.07));
        }
      }
      const tgeo = new BufferGeometry();
      tgeo.setAttribute('position', new BufferAttribute(new Float32Array(segs), 3));
      const tentMat = new LineBasicMaterial({ color: '#ff8fe0', transparent: true, opacity: 0.42, blending: AdditiveBlending, depthWrite: false });
      const tentacles = new LineSegments(tgeo, tentMat);
      root.add(bell, tentacles);
      const base = new Vector3(WORLD.spawn.x + range(rng, -50, 50), range(rng, 14, 30), WORLD.spawn.z + range(rng, -50, 50));
      root.position.copy(base);
      root.scale.setScalar(range(rng, 0.72, 1.55));
      this.jellies.push({
        root, bell, bellMat, tentacles, tentMat, base,
        phase: range(rng, 0, 6.28),
        drift: new Vector3(range(rng, -1, 1), 0, range(rng, -1, 1)).normalize(),
        targetColor: new Color('#ff8fe0'),
      });
      this.group.add(root);
    }
  }

  private spawnBubble(x: number, y: number, z: number, speed: number): void {
    const i = this.bubbleCursor;
    this.bubbleCursor = (this.bubbleCursor + 1) % this.bubbleLife.length;
    this.bubblePos[i * 3] = x;
    this.bubblePos[i * 3 + 1] = y;
    this.bubblePos[i * 3 + 2] = z;
    this.bubbleLife[i] = 1;
    this.bubbleVel[i] = speed;
  }

  update(sim: Sim, vents: readonly VentPlacement[], biome: BiomeBlueprint, dt: number, time: number, pixelHeight: number): void {
    const sub = sim.sub;
    const speed = sub.vel.length();
    const wash = speed * (sub.boosting ? 15 : 5) * dt;
    this.behind.set(Math.sin(sub.heading) * 1.9, 0, Math.cos(sub.heading) * 1.9);
    for (let k = 0; k < Math.floor(wash + Math.random()); k++) {
      this.spawnBubble(
        sub.pos.x + this.behind.x + (Math.random() - 0.5) * 0.5,
        sub.pos.y + (Math.random() - 0.5) * 0.5,
        sub.pos.z + this.behind.z + (Math.random() - 0.5) * 0.5,
        1 + Math.random() * 1.5,
      );
    }

    this.ventTimer -= dt;
    if (this.ventTimer <= 0 && vents.length > 0) {
      this.ventTimer = 0.09;
      for (const v of vents) {
        if ((v.x - sub.pos.x) ** 2 + (v.z - sub.pos.z) ** 2 > 72 * 72) continue;
        this.spawnBubble(v.x + (Math.random() - 0.5) * 0.45, v.y + v.height + 0.1, v.z + (Math.random() - 0.5) * 0.45, 2 + Math.random() * 1.8);
      }
    }

    for (let i = 0; i < this.bubbleLife.length; i++) {
      if (this.bubbleLife[i] <= 0) continue;
      this.bubbleLife[i] -= dt * 0.12;
      this.bubblePos[i * 3 + 1] += this.bubbleVel[i] * dt;
      this.bubblePos[i * 3] += Math.sin(time * 3 + i) * 0.3 * dt;
      if (this.bubbleLife[i] <= 0 || this.bubblePos[i * 3 + 1] > WORLD.surfaceY - 0.5) {
        this.bubbleLife[i] = 0;
        this.bubblePos[i * 3 + 1] = -999;
      }
    }
    const attrs = this.bubbles.geometry.attributes;
    attrs.position.needsUpdate = true;
    attrs.aLife.needsUpdate = true;
    (this.bubbles.material as ShaderMaterial).uniforms.uScale.value = pixelHeight * 0.6;

    // Recycle jellyfish around the submarine & tint them gently toward the active biome palette.
    const palette = biome.jellies;
    const colorLerp = 1 - Math.exp(-dt * 1.2);
    for (let idx = 0; idx < this.jellies.length; idx++) {
      const j = this.jellies[idx];
      j.targetColor.set(palette[idx % palette.length]);
      (j.bellMat.uniforms.uColor.value as Color).lerp(j.targetColor, colorLerp);
      j.tentMat.color.lerp(j.targetColor, colorLerp);

      const t = time * 0.9 + j.phase;
      const contract = Math.pow(Math.max(0, Math.sin(t)), 3);
      j.bell.scale.set(1 - contract * 0.25, 1 + contract * 0.18, 1 - contract * 0.25);
      j.base.addScaledVector(j.drift, dt * 0.32);
      j.base.y += contract * dt * 0.55 - dt * 0.12;
      j.base.y = Math.min(34, Math.max(10, j.base.y));

      // Wrap far-behind jellies ahead into the new biome horizon.
      const dx = j.base.x - sub.pos.x;
      const dz = j.base.z - sub.pos.z;
      if (dx * dx + dz * dz > 68 * 68) {
        const ang = Math.atan2(dz, dx) + Math.PI + (Math.random() - 0.5) * 1.1;
        const dist = 42 + Math.random() * 20;
        j.base.x = sub.pos.x + Math.cos(ang) * dist;
        j.base.z = sub.pos.z + Math.sin(ang) * dist;
      }

      j.root.position.copy(j.base);
      j.tentacles.rotation.y = Math.sin(t * 0.5) * 0.3;
      j.tentacles.scale.y = 1 + contract * 0.1;
    }
  }
}
