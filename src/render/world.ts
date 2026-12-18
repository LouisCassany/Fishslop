import { ACESFilmicToneMapping, PCFShadowMap, Scene, SRGBColorSpace, StereoCamera, Vector3, WebGLRenderer } from 'three';
import { RENDER, WORLD } from '../core/config';
import type { ReefLayout } from '../core/layout';
import type { Sim } from '../core/sim';
import type { Terrain } from '../core/terrain';
import { ChaseCamera } from './camera';
import { Effects } from './effects';
import { Environment } from './environment';
import { FishRenderer } from './fishRenderer';
import { Post } from './post';
import { Reef } from './reef';
import { globalUniforms, setFxFastMode } from './shared';
import { Submarine } from './submarine';

export type Quality = 'high' | 'low';

/** Owns the WebGL renderer and every visual system; knows nothing about input or UI. */
export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly cam: ChaseCamera;
  readonly effects: Effects;
  private readonly env: Environment;
  private readonly reef: Reef;
  private readonly fish: FishRenderer;
  private readonly sub: Submarine;
  private readonly post: Post | null;
  private readonly stereoCam = new StereoCamera();
  private pixelRatio: number;
  private night = 0;
  private nightTarget = 0;
  private readonly terrain: Terrain;
  private readonly frameTimes: number[] = [];
  private adaptCooldown = 3;
  private width = 1;
  private height = 1;
  private firstFrame = true;
  private firstPerson = false;
  private stereoMode = false;
  readonly quality: Quality;
  private readonly pixelCap: number;
  private readonly projVec = new Vector3();
  private readonly camWorldPos = new Vector3();
  private readonly attractTarget = new Vector3(-4, 10, -14);

  /** `pixelCap` caps the render resolution (e.g. ?scale=0.4 for software-GL test runs). */
  constructor(canvas: HTMLCanvasElement, terrain: Terrain, layout: ReefLayout, quality: Quality, pixelCap?: number) {
    this.quality = quality;
    this.terrain = terrain;
    const lowDetail = quality === 'low';
    setFxFastMode(lowDetail);
    this.renderer = new WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local');
    const shadows = quality === 'high';
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.pixelCap = pixelCap ?? (quality === 'high' ? RENDER.maxPixelRatio : 1);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.pixelCap);
    this.renderer.setPixelRatio(this.pixelRatio);

    globalUniforms.uSurfaceY.value = WORLD.surfaceY;

    this.cam = new ChaseCamera(1);
    this.stereoCam.eyeSep = 0.064;
    this.env = new Environment(this.scene, terrain, shadows, lowDetail);
    this.reef = new Reef(layout, shadows, lowDetail);
    this.fish = new FishRenderer(shadows);
    this.sub = new Submarine(shadows, lowDetail);
    this.effects = new Effects(layout, shadows, lowDetail);
    this.scene.add(this.cam.rig, this.reef.group, this.fish.group, this.sub.root, this.effects.group);

    // Scene passes render linear HDR into targets; OutputPass (or the direct render) applies ACES once.
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.post = quality === 'high' ? new Post(this.renderer, this.scene, this.cam.camera) : null;
  }

  setFirstPerson(on: boolean): void {
    this.firstPerson = on;
    this.cam.setFirstPerson(on);
    this.sub.setFirstPerson(on);
  }

  get isFirstPerson(): boolean {
    return this.firstPerson;
  }

  setStereo(on: boolean): void {
    this.stereoMode = on;
    if (!on && !this.renderer.xr.isPresenting) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, this.width, this.height);
    }
  }

  get isStereo(): boolean {
    return this.stereoMode;
  }

  resize(w: number, h: number): void {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    this.width = safeW;
    this.height = safeH;
    if (!this.renderer.xr.isPresenting) {
      this.renderer.setSize(safeW, safeH, false);
    }
    const aspect = safeW / safeH;
    this.cam.camera.aspect = aspect;
    this.cam.camera.fov = aspect < 1 ? Math.min(78, RENDER.fov + (1 - aspect) * 26) : RENDER.fov;
    this.cam.camera.updateProjectionMatrix();
    this.post?.setSize(safeW, safeH, this.pixelRatio);
    this.env.setPixelScale(safeH * this.pixelRatio);
  }

  setNight(on: boolean): void {
    this.nightTarget = on ? 1 : 0;
  }

  get isNight(): boolean {
    return this.nightTarget > 0.5;
  }

  /** Warm up shaders so the first dive does not hitch. */
  compile(): void {
    this.renderer.compile(this.scene, this.cam.camera);
  }

  render(sim: Sim, frameDt: number, time: number, attract: boolean): void {
    const xrPresenting = this.renderer.xr.isPresenting;
    const levelHorizon = xrPresenting || this.stereoMode || this.cam.gyroActive;
    this.night += (this.nightTarget - this.night) * Math.min(1, frameDt * 1.5);
    globalUniforms.uTime.value = time;
    globalUniforms.uNight.value = this.night;

    if (attract) this.cam.attract(time, this.attractTarget);
    else this.cam.update(sim.sub, this.terrain, frameDt, this.firstFrame, xrPresenting, levelHorizon);
    this.firstFrame = attract;

    this.env.update(this.night, sim.sub.pos, this.cam.getWorldPos(this.camWorldPos));
    this.reef.update(time, this.night);
    const vf = sim.veilfin.fish;
    const vfAlpha = vf ? Math.min(1, 0.06 + vf.highlight * 0.5) * Math.max(0, 1 - sim.veilfin.leaving / 4) : 0;
    this.fish.update(sim.fish, vf, vfAlpha, frameDt);
    this.sub.update(sim.sub, time, this.night, levelHorizon);
    if (this.firstPerson || xrPresenting) {
      this.sub.updateCockpitHud(sim, time);
    }
    this.effects.update(sim, frameDt, time, this.height * this.pixelRatio);
    this.post?.setNight(this.night);

    if (xrPresenting) {
      this.renderer.render(this.scene, this.cam.camera);
      return;
    }

    if (this.stereoMode) {
      this.cam.camera.updateMatrixWorld();
      this.stereoCam.aspect = 0.5;
      this.stereoCam.update(this.cam.camera);
      const halfW = Math.floor(this.width / 2);
      const rightW = Math.ceil(this.width / 2);
      this.renderer.setScissorTest(true);
      this.renderer.setScissor(0, 0, halfW, this.height);
      this.renderer.setViewport(0, 0, halfW, this.height);
      this.renderer.render(this.scene, this.stereoCam.cameraL);
      this.renderer.setScissor(halfW, 0, rightW, this.height);
      this.renderer.setViewport(halfW, 0, rightW, this.height);
      this.renderer.render(this.scene, this.stereoCam.cameraR);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, this.width, this.height);
      return;
    }

    if (this.post) this.post.render();
    else this.renderer.render(this.scene, this.cam.camera);

    this.adapt(frameDt);
  }

  /** Drop resolution when frames run long; recover slowly when there is headroom. */
  private adapt(dt: number): void {
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    this.adaptCooldown -= dt;
    if (this.adaptCooldown > 0 || this.frameTimes.length < 60) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    let next = this.pixelRatio;
    const ceiling = Math.min(window.devicePixelRatio || 1, this.pixelCap);
    const floor = Math.min(RENDER.minPixelRatio, ceiling);
    if (median > 1 / 42) next = Math.max(floor, this.pixelRatio - 0.15);
    else if (median < 1 / 56) next = Math.min(ceiling, this.pixelRatio + 0.1);
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize(this.width, this.height);
      this.frameTimes.length = 0;
    }
    this.adaptCooldown = this.quality === 'low' ? 1.5 : 2;
  }

  /** Project a world point to CSS pixels (for floating labels). */
  project(p: Vector3): { x: number; y: number; visible: boolean } {
    const v = this.projVec.copy(p).project(this.cam.camera);
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height, visible: v.z >= -1 && v.z <= 1 };
  }

  burstAt(p: Vector3, n: number): void {
    this.effects.burst(p, n);
  }

  get stats(): { calls: number; triangles: number; pixelRatio: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, pixelRatio: this.pixelRatio };
  }
}
