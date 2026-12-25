import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide,
  FogExp2, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Points,
  Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3,
} from 'three';
import type { BiomeBlueprint, LightPalette } from '../core/biomes';
import { RENDER, WORLD } from '../core/config';
import { createNoise2D, createRng, range } from '../core/noise';
import type { BiomeSample, OpenWorld } from '../core/openWorld';
import { applyWorldFx, globalUniforms } from './shared';
import { dotTexture, rippleNormalTexture, sandTexture } from './textures';

interface ColorSet {
  fog: Color;
  deep: Color;
  surface: Color;
  hemiSky: Color;
  hemiGround: Color;
  sun: Color;
  caustic: Color;
  ray: Color;
  snowBase: Color;
  snowGlow: Color;
  fogDensity: number;
  sunIntensity: number;
  hemiIntensity: number;
  causticStrength: number;
  rayOpacity: number;
  snowGlowFrac: number;
}

function toColorSet(p: LightPalette): ColorSet {
  return {
    fog: new Color(p.fog),
    deep: new Color(p.deep),
    surface: new Color(p.surface),
    hemiSky: new Color(p.hemiSky),
    hemiGround: new Color(p.hemiGround),
    sun: new Color(p.sun),
    caustic: new Color(p.caustic),
    ray: new Color(p.ray),
    snowBase: new Color(p.snowBase),
    snowGlow: new Color(p.snowGlow),
    fogDensity: p.fogDensity,
    sunIntensity: p.sunIntensity,
    hemiIntensity: p.hemiIntensity,
    causticStrength: p.causticStrength,
    rayOpacity: p.rayOpacity,
    snowGlowFrac: p.snowGlowFrac,
  };
}

interface BiomeTerrainColors {
  sand: Color;
  darkSand: Color;
  rock: Color;
  accent: Color;
}

export class Environment {
  readonly group = new Group();
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly fog: FogExp2;
  private readonly skyMesh: Mesh;
  private readonly skyMat: ShaderMaterial;
  private readonly surfaceMesh: Mesh;
  private readonly surfaceMat: ShaderMaterial;
  private readonly raysGroup: InstancedMesh;
  private readonly raysMat: ShaderMaterial;
  private readonly snowMat: ShaderMaterial;
  private readonly terrainMesh: Mesh;
  private readonly terrainGeo: PlaneGeometry;
  private readonly terrainPos: BufferAttribute;
  private readonly terrainCol: BufferAttribute;
  private readonly terrainUv: BufferAttribute;
  private readonly terrainSize: number;
  private readonly terrainRes: number;
  private readonly cellStep: number;
  private lastSnapX = Number.NaN;
  private lastSnapZ = Number.NaN;
  private openWorld: OpenWorld;
  private readonly colorNoise = createNoise2D(33);
  private readonly terrainPaletteCache = new Map<string, BiomeTerrainColors>();
  private readonly lightCache = new Map<string, { day: ColorSet; night: ColorSet; sunDir: Vector3 }>();

  // Smoothly interpolated live atmosphere state (cross-fades seamlessly across biome borders).
  private readonly curFog = new Color();
  private readonly curDeep = new Color();
  private readonly curSurface = new Color();
  private readonly curHemiSky = new Color();
  private readonly curHemiGround = new Color();
  private readonly curSun = new Color();
  private readonly curCaustic = new Color();
  private readonly curRay = new Color();
  private readonly curSnowBase = new Color();
  private readonly curSnowGlow = new Color();
  private readonly curSunDir = new Vector3(0.3, 1, 0.2).normalize();
  private curFogDensity = 0.017;
  private curSunIntensity = 2.6;
  private curHemiIntensity = 1.25;
  private curCausticStrength = 1.0;
  private curRayOpacity = 0.09;
  private curSnowGlowFrac = 0.16;
  private curHeadlightScale = 0.4;
  private initializedBlend = false;

  // Scratch colors for zero-GC per-frame blending.
  private readonly tFog = new Color();
  private readonly tDeep = new Color();
  private readonly tSurface = new Color();
  private readonly tHemiSky = new Color();
  private readonly tHemiGround = new Color();
  private readonly tSun = new Color();
  private readonly tCaustic = new Color();
  private readonly tRay = new Color();
  private readonly tSnowBase = new Color();
  private readonly tSnowGlow = new Color();
  private readonly tSunDir = new Vector3();
  private readonly tc1 = new Color();
  private readonly tc2 = new Color();

  headlightScale = 0.4;

  constructor(private readonly scene: Scene, openWorld: OpenWorld, shadows: boolean, lowDetail = false) {
    this.openWorld = openWorld;
    this.terrainSize = lowDetail ? WORLD.terrainSizeLow : WORLD.terrainSizeHigh;
    this.terrainRes = lowDetail ? WORLD.terrainSegmentsLow : WORLD.terrainSegmentsHigh;
    this.cellStep = this.terrainSize / this.terrainRes;

    const initialSample = openWorld.sampleBiome(WORLD.spawn.x, WORLD.spawn.z);
    const initDay = this.getBiomeLight(initialSample.primary).day;

    this.fog = new FogExp2(initDay.fog.getHex(), initDay.fogDensity);
    scene.fog = this.fog;
    scene.background = initDay.fog.clone();

    this.hemi = new HemisphereLight(initDay.hemiSky, initDay.hemiGround, initDay.hemiIntensity);
    this.group.add(this.hemi);

    this.sun = new DirectionalLight(initDay.sun, initDay.sunIntensity);
    this.sun.position.copy(globalUniforms.uSunDir.value).multiplyScalar(60);
    if (shadows) {
      this.sun.castShadow = true;
      const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
      const mapSize = coarse ? 1024 : RENDER.shadowMapSize;
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -36;
      cam.right = cam.top = 36;
      cam.near = 1;
      cam.far = 150;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.04;
    }
    this.group.add(this.sun, this.sun.target);

    const sky = this.buildSky(initDay, lowDetail);
    this.skyMesh = sky.mesh;
    this.skyMat = sky.mat;
    const surface = this.buildSurface(initDay, lowDetail);
    this.surfaceMesh = surface.mesh;
    this.surfaceMat = surface.mat;
    const rays = this.buildRays(initDay, lowDetail);
    this.raysGroup = rays.mesh;
    this.raysMat = rays.mat;
    this.snowMat = this.buildSnow(initDay, lowDetail);

    // Sliding world-space terrain plane.
    this.terrainGeo = new PlaneGeometry(this.terrainSize, this.terrainSize, this.terrainRes, this.terrainRes);
    this.terrainGeo.rotateX(-Math.PI / 2);
    this.terrainPos = this.terrainGeo.attributes.position as BufferAttribute;
    this.terrainUv = this.terrainGeo.attributes.uv as BufferAttribute;
    this.terrainCol = new BufferAttribute(new Float32Array(this.terrainPos.count * 3), 3);
    this.terrainGeo.setAttribute('color', this.terrainCol);
    const mat = applyWorldFx(new MeshStandardMaterial({
      vertexColors: true,
      map: sandTexture(),
      normalMap: rippleNormalTexture(),
      normalScale: new Vector2(0.55, 0.55),
      roughness: 0.92,
      metalness: 0,
    }), { key: 'open-terrain' });
    this.terrainMesh = new Mesh(this.terrainGeo, mat);
    this.terrainMesh.receiveShadow = shadows;
    this.terrainMesh.frustumCulled = false;
    this.terrainMesh.name = 'terrain';
    this.group.add(this.terrainMesh);

    globalUniforms.uSurfaceY.value = WORLD.surfaceY;
    this.rebuildTerrain(WORLD.spawn.x, WORLD.spawn.z);
    this.update(0, initialSample, new Vector3(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z), new Vector3(WORLD.spawn.x, WORLD.spawn.y, WORLD.spawn.z), 1);
    scene.add(this.group);
  }

  setOpenWorld(openWorld: OpenWorld, focusX: number, focusZ: number): void {
    this.openWorld = openWorld;
    this.lastSnapX = Number.NaN;
    this.lastSnapZ = Number.NaN;
    this.initializedBlend = false;
    this.rebuildTerrain(focusX, focusZ);
  }

  private getBiomeLight(bp: BiomeBlueprint) {
    let entry = this.lightCache.get(bp.id);
    if (!entry) {
      entry = {
        day: toColorSet(bp.day),
        night: toColorSet(bp.night),
        sunDir: new Vector3(bp.sunDir[0], bp.sunDir[1], bp.sunDir[2]).normalize(),
      };
      this.lightCache.set(bp.id, entry);
    }
    return entry;
  }

  private getTerrainColors(bp: BiomeBlueprint): BiomeTerrainColors {
    let entry = this.terrainPaletteCache.get(bp.id);
    if (!entry) {
      entry = {
        sand: new Color(bp.terrain.sand),
        darkSand: new Color(bp.terrain.darkSand),
        rock: new Color(bp.terrain.rock),
        accent: new Color(bp.terrain.accent),
      };
      this.terrainPaletteCache.set(bp.id, entry);
    }
    return entry;
  }

  private sampleTerrainColor(x: number, y: number, z: number, slope: number, out: Color): void {
    const sample = this.openWorld.sampleBiome(x, z);
    const n = this.colorNoise(x * 0.08, z * 0.08);
    const accentN = Math.max(0, this.colorNoise(x * 0.032 + 9, z * 0.032) - 0.3) * 0.65;
    const p1 = this.getTerrainColors(sample.primary);
    this.tc1.copy(p1.sand).lerp(p1.darkSand, Math.min(1, Math.max(0, 0.45 - y * 0.09 + n * 0.25)));
    this.tc1.lerp(p1.rock, Math.min(1, Math.max(0, (slope - 0.1) * 3.1 + (y - 11) * 0.04)));
    this.tc1.lerp(p1.accent, accentN);
    if (sample.blend > 0.004) {
      const p2 = this.getTerrainColors(sample.secondary);
      this.tc2.copy(p2.sand).lerp(p2.darkSand, Math.min(1, Math.max(0, 0.45 - y * 0.09 + n * 0.25)));
      this.tc2.lerp(p2.rock, Math.min(1, Math.max(0, (slope - 0.1) * 3.1 + (y - 11) * 0.04)));
      this.tc2.lerp(p2.accent, accentN);
      this.tc1.lerp(this.tc2, sample.blend);
    }
    out.copy(this.tc1);
  }

  private rebuildTerrain(centerX: number, centerZ: number): void {
    const snapX = Math.round(centerX / this.cellStep) * this.cellStep;
    const snapZ = Math.round(centerZ / this.cellStep) * this.cellStep;
    if (snapX === this.lastSnapX && snapZ === this.lastSnapZ) return;
    this.lastSnapX = snapX;
    this.lastSnapZ = snapZ;

    this.terrainMesh.position.set(snapX, 0, snapZ);
    const count = this.terrainPos.count;
    for (let k = 0; k < count; k++) {
      const lx = this.terrainPos.getX(k);
      const lz = this.terrainPos.getZ(k);
      const wx = snapX + lx;
      const wz = snapZ + lz;
      const wy = this.openWorld.heightAt(wx, wz);
      this.terrainPos.setY(k, wy);
      this.terrainUv.setXY(k, wx / 4, wz / 4);
    }
    this.terrainPos.needsUpdate = true;
    this.terrainUv.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();

    const nrm = this.terrainGeo.attributes.normal as BufferAttribute;
    const col = new Color();
    for (let k = 0; k < count; k++) {
      const wx = snapX + this.terrainPos.getX(k);
      const wy = this.terrainPos.getY(k);
      const wz = snapZ + this.terrainPos.getZ(k);
      const slope = 1 - nrm.getY(k);
      this.sampleTerrainColor(wx, wy, wz, slope, col);
      this.terrainCol.setXYZ(k, col.r, col.g, col.b);
    }
    this.terrainCol.needsUpdate = true;
  }

  private buildSky(init: ColorSet, lowDetail: boolean) {
    const mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uFog: { value: init.fog.clone() },
        uDeep: { value: init.deep.clone() },
        uSurface: { value: init.surface.clone() },
        uSunDir: globalUniforms.uSunDir,
        uTime: globalUniforms.uTime,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFog; uniform vec3 uDeep; uniform vec3 uSurface; uniform vec3 uSunDir; uniform float uTime;
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 col = mix(uFog, uDeep, smoothstep(0.0, -0.6, y));
          col = mix(col, uSurface * 0.72, smoothstep(0.1, 0.9, y));
          float sun = pow(max(dot(vDir, normalize(uSunDir)), 0.0), 22.0);
          col += uSurface * sun * 0.65;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new Mesh(new SphereGeometry(500, lowDetail ? 18 : 30, lowDetail ? 10 : 16), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    this.group.add(mesh);
    return { mesh, mat };
  }

  private buildSurface(init: ColorSet, lowDetail: boolean) {
    const mat = new ShaderMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: globalUniforms.uTime,
        uNight: globalUniforms.uNight,
        uSurface: { value: init.surface.clone() },
        uFog: { value: init.fog.clone() },
        uFogDensity: { value: init.fogDensity },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uNight; uniform vec3 uSurface; uniform vec3 uFog; uniform float uFogDensity;
        varying vec3 vWorld;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
        }
        void main() {
          vec3 v = normalize(vWorld - cameraPosition);
          vec2 p = vWorld.xz * 0.08;
          float n = ${lowDetail ? 'vnoise(p + uTime * 0.25)' : 'vnoise(p + uTime * 0.25) * 0.6 + vnoise(p * 2.3 - uTime * 0.31) * 0.4'};
          float ripple = pow(clamp(1.0 - abs(n * 2.0 - 1.0), 0.0, 1.0), 6.0);
          float window = smoothstep(0.45, 0.95, v.y);
          vec3 col = mix(uFog * 1.35, uSurface * 1.55, window);
          col += uSurface * ripple * (0.5 + window) * (1.0 - uNight * 0.55);
          float dist = length(vWorld - cameraPosition);
          float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * 0.35);
          col = mix(col, uFog, fogF);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new Mesh(new PlaneGeometry(620, 620, 1, 1), mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = WORLD.surfaceY;
    mesh.renderOrder = -5;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, mat };
  }

  private buildRays(init: ColorSet, lowDetail: boolean) {
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      fog: false,
      uniforms: {
        uTime: globalUniforms.uTime,
        uColor: { value: init.ray.clone() },
        uOpacity: { value: init.rayOpacity },
      },
      vertexShader: /* glsl */ `
        varying float vH; varying vec3 vN; varying vec3 vView; varying float vSeed;
        void main() {
          vH = uv.y;
          vec4 w = instanceMatrix * vec4(position, 1.0);
          vSeed = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.07;
          vec4 mv = modelViewMatrix * w;
          vView = normalize(-mv.xyz);
          vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor; uniform float uOpacity;
        varying float vH; varying vec3 vN; varying vec3 vView; varying float vSeed;
        void main() {
          float edge = pow(clamp(abs(dot(vN, vView)), 0.0, 1.0), 1.6);
          float fade = smoothstep(0.0, 0.85, vH) * (1.0 - smoothstep(0.96, 1.0, vH));
          float flicker = 0.65 + 0.35 * sin(uTime * 0.6 + vSeed * 7.0) * sin(uTime * 0.23 + vSeed * 3.0);
          float a = edge * fade * flicker * uOpacity;
          gl_FragColor = vec4(uColor * a, a);
        }`,
    });
    const geo = new CylinderGeometry(1.2, 4.6, 1, lowDetail ? 9 : 18, 1, true);
    geo.translate(0, 0.5, 0);
    const count = lowDetail ? 10 : 20;
    const mesh = new InstancedMesh(geo, mat, count);
    const rng = createRng(77);
    const m = new Matrix4();
    const d = new Object3D();
    for (let i = 0; i < count; i++) {
      const x = range(rng, -62, 62);
      const z = range(rng, -62, 62);
      const len = range(rng, 34, 48);
      d.position.set(x, WORLD.surfaceY - len, z);
      d.rotation.set(range(rng, -0.08, 0.08) + 0.12, range(rng, 0, Math.PI), range(rng, -0.08, 0.08));
      const w = range(rng, 0.65, 1.65);
      d.scale.set(w, len, w);
      d.updateMatrix();
      m.copy(d.matrix);
      mesh.setMatrixAt(i, m);
    }
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    this.group.add(mesh);
    return { mesh, mat };
  }

  private buildSnow(init: ColorSet, lowDetail: boolean): ShaderMaterial {
    const count = lowDetail ? 700 : 2800;
    const box = 60;
    const rng = createRng(5);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rng() * box;
      pos[i * 3 + 1] = rng() * box;
      pos[i * 3 + 2] = rng() * box;
      seed[i] = rng();
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: globalUniforms.uTime,
        uNight: globalUniforms.uNight,
        uCam: { value: new Vector3() },
        uBox: { value: box },
        uMap: { value: dotTexture() },
        uScale: { value: 400 },
        uSnowBase: { value: init.snowBase.clone() },
        uSnowGlow: { value: init.snowGlow.clone() },
        uGlowFrac: { value: init.snowGlowFrac },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime; uniform vec3 uCam; uniform float uBox; uniform float uScale;
        varying float vAlpha; varying float vSeed;
        void main() {
          vec3 drift = vec3(sin(uTime * 0.2 + aSeed * 40.0) * 0.6, -uTime * (0.15 + aSeed * 0.25), cos(uTime * 0.17 + aSeed * 30.0) * 0.6);
          vec3 p = mod(position + drift - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vAlpha = smoothstep(uBox * 0.5, uBox * 0.2, d) * smoothstep(0.3, 2.0, d);
          vSeed = aSeed;
          gl_PointSize = uScale * (0.03 + aSeed * 0.05) / max(d, 0.1);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uNight; uniform float uTime;
        uniform vec3 uSnowBase; uniform vec3 uSnowGlow; uniform float uGlowFrac;
        varying float vAlpha; varying float vSeed;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
          float glow = step(1.0 - uGlowFrac, vSeed) * (0.45 + 0.55 * sin(uTime * 2.0 + vSeed * 60.0));
          vec3 col = mix(uSnowBase * (1.0 - uNight * 0.45), uSnowGlow * 1.9, glow);
          gl_FragColor = vec4(col * a * (0.35 + glow), a);
        }`,
    });
    const pts = new Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    this.group.add(pts);
    return mat;
  }

  /** Smoothly cross-fades lighting, fog, rays, caustics, and slides the terrain mesh under the sub. */
  update(night: number, sample: BiomeSample, focus: Vector3, camera: Vector3, dt: number): void {
    this.rebuildTerrain(focus.x, focus.z);

    const b1 = this.getBiomeLight(sample.primary);
    const b2 = this.getBiomeLight(sample.secondary);
    const w = sample.blend;

    // Spatial target = (day->night) blended between primary and secondary biomes.
    const mixSet = (a1: Color, n1: Color, a2: Color, n2: Color, out: Color) => {
      out.copy(a1).lerp(n1, night);
      if (w > 0.002) {
        this.tc1.copy(a2).lerp(n2, night);
        out.lerp(this.tc1, w);
      }
      return out;
    };

    const fog = mixSet(b1.day.fog, b1.night.fog, b2.day.fog, b2.night.fog, this.tFog);
    const deep = mixSet(b1.day.deep, b1.night.deep, b2.day.deep, b2.night.deep, this.tDeep);
    const surface = mixSet(b1.day.surface, b1.night.surface, b2.day.surface, b2.night.surface, this.tSurface);
    const hemiSky = mixSet(b1.day.hemiSky, b1.night.hemiSky, b2.day.hemiSky, b2.night.hemiSky, this.tHemiSky);
    const hemiGround = mixSet(b1.day.hemiGround, b1.night.hemiGround, b2.day.hemiGround, b2.night.hemiGround, this.tHemiGround);
    const sun = mixSet(b1.day.sun, b1.night.sun, b2.day.sun, b2.night.sun, this.tSun);
    const caustic = mixSet(b1.day.caustic, b1.night.caustic, b2.day.caustic, b2.night.caustic, this.tCaustic);
    const ray = mixSet(b1.day.ray, b1.night.ray, b2.day.ray, b2.night.ray, this.tRay);
    const snowBase = mixSet(b1.day.snowBase, b1.night.snowBase, b2.day.snowBase, b2.night.snowBase, this.tSnowBase);
    const snowGlow = mixSet(b1.day.snowGlow, b1.night.snowGlow, b2.day.snowGlow, b2.night.snowGlow, this.tSnowGlow);

    const mixNum = (d1: number, n1: number, d2: number, n2: number) => {
      const v1 = d1 + (n1 - d1) * night;
      if (w <= 0.002) return v1;
      const v2 = d2 + (n2 - d2) * night;
      return v1 + (v2 - v1) * w;
    };

    const fogDensity = mixNum(b1.day.fogDensity, b1.night.fogDensity, b2.day.fogDensity, b2.night.fogDensity);
    const sunIntensity = mixNum(b1.day.sunIntensity, b1.night.sunIntensity, b2.day.sunIntensity, b2.night.sunIntensity);
    const hemiIntensity = mixNum(b1.day.hemiIntensity, b1.night.hemiIntensity, b2.day.hemiIntensity, b2.night.hemiIntensity);
    const causticStrength = mixNum(b1.day.causticStrength, b1.night.causticStrength, b2.day.causticStrength, b2.night.causticStrength);
    const rayOpacity = mixNum(b1.day.rayOpacity, b1.night.rayOpacity, b2.day.rayOpacity, b2.night.rayOpacity);
    const snowGlowFrac = mixNum(b1.day.snowGlowFrac, b1.night.snowGlowFrac, b2.day.snowGlowFrac, b2.night.snowGlowFrac);
    const headlightTarget = sample.primary.headlightScale + (sample.secondary.headlightScale - sample.primary.headlightScale) * w;
    this.tSunDir.copy(b1.sunDir).lerp(b2.sunDir, w).normalize();

    const k = this.initializedBlend ? 1 - Math.exp(-dt * 1.4) : 1;
    this.initializedBlend = true;
    this.curFog.lerp(fog, k);
    this.curDeep.lerp(deep, k);
    this.curSurface.lerp(surface, k);
    this.curHemiSky.lerp(hemiSky, k);
    this.curHemiGround.lerp(hemiGround, k);
    this.curSun.lerp(sun, k);
    this.curCaustic.lerp(caustic, k);
    this.curRay.lerp(ray, k);
    this.curSnowBase.lerp(snowBase, k);
    this.curSnowGlow.lerp(snowGlow, k);
    this.curSunDir.lerp(this.tSunDir, k).normalize();
    this.curFogDensity += (fogDensity - this.curFogDensity) * k;
    this.curSunIntensity += (sunIntensity - this.curSunIntensity) * k;
    this.curHemiIntensity += (hemiIntensity - this.curHemiIntensity) * k;
    this.curCausticStrength += (causticStrength - this.curCausticStrength) * k;
    this.curRayOpacity += (rayOpacity - this.curRayOpacity) * k;
    this.curSnowGlowFrac += (snowGlowFrac - this.curSnowGlowFrac) * k;
    this.curHeadlightScale += (headlightTarget - this.curHeadlightScale) * k;
    this.headlightScale = this.curHeadlightScale;

    this.fog.color.copy(this.curFog);
    this.fog.density = this.curFogDensity;
    if (this.scene.background instanceof Color) this.scene.background.copy(this.curFog);

    globalUniforms.uSunDir.value.copy(this.curSunDir);
    (globalUniforms.uCausticColor.value as Color).copy(this.curCaustic);
    globalUniforms.uCaustic.value = this.curCausticStrength;

    (this.skyMat.uniforms.uFog.value as Color).copy(this.curFog);
    (this.skyMat.uniforms.uDeep.value as Color).copy(this.curDeep);
    (this.skyMat.uniforms.uSurface.value as Color).copy(this.curSurface);
    (this.surfaceMat.uniforms.uSurface.value as Color).copy(this.curSurface);
    (this.surfaceMat.uniforms.uFog.value as Color).copy(this.curFog);
    this.surfaceMat.uniforms.uFogDensity.value = this.curFogDensity;
    (this.raysMat.uniforms.uColor.value as Color).copy(this.curRay);
    this.raysMat.uniforms.uOpacity.value = this.curRayOpacity;
    (this.snowMat.uniforms.uSnowBase.value as Color).copy(this.curSnowBase);
    (this.snowMat.uniforms.uSnowGlow.value as Color).copy(this.curSnowGlow);
    this.snowMat.uniforms.uGlowFrac.value = this.curSnowGlowFrac;

    this.hemi.color.copy(this.curHemiSky);
    this.hemi.groundColor.copy(this.curHemiGround);
    this.hemi.intensity = this.curHemiIntensity;
    this.sun.color.copy(this.curSun);
    this.sun.intensity = this.curSunIntensity;

    // Keep sky dome, sea surface, and light rays centered smoothly on the sub.
    this.skyMesh.position.set(camera.x, camera.y, camera.z);
    this.surfaceMesh.position.set(focus.x, WORLD.surfaceY, focus.z);
    const raySnap = 16;
    this.raysGroup.position.set(Math.round(focus.x / raySnap) * raySnap, 0, Math.round(focus.z / raySnap) * raySnap);
    (this.snowMat.uniforms.uCam.value as Vector3).copy(camera);

    const fx = Math.round(focus.x);
    const fz = Math.round(focus.z);
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx, 0, fz).addScaledVector(this.curSunDir, 72);
  }

  setPixelScale(heightPx: number): void {
    this.snowMat.uniforms.uScale.value = heightPx * 0.55;
  }
}
