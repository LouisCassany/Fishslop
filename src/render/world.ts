import { ACESFilmicToneMapping, PCFShadowMap, Scene, SRGBColorSpace, StereoCamera, Vector3, WebGLRenderer } from 'three';
import { RENDER, WORLD } from '../core/config';
import type { OpenWorld } from '../core/openWorld';
import type { Sim } from '../core/sim';
import { ChaseCamera } from './camera';
import { ChunkStreamer } from './chunkStreamer';
import { Effects } from './effects';
import { Environment } from './environment';
import { FishRenderer } from './fishRenderer';
import { Post } from './post';
import { globalUniforms, setFxFastMode } from './shared';
import { Submarine } from './submarine';

export type Quality = 'high' | 'low';

/** Owns the WebGL renderer and every streaming visual system for the seamless open ocean. */
export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly cam: ChaseCamera;
  readonly effects: Effects;
  readonly chunks: ChunkStreamer;
  private readonly env: Environment;
  private readonly fish: FishRenderer;
  private readonly sub: Submarine;
  private readonly post: Post | null;
  private readonly stereoCam = new StereoCamera();
  private pixelRatio: number;
  private night = 0;
  private nightTarget = 0;
  private openWorld: OpenWorld;
  private readonly frameTimes: number[] = [];
  private adaptCooldown = 3;
  private width = 1;
  private height = 1;
  private firstFrame = true;
  private firstPerson = false;
  private stereoMode = false;
  readonly quality: Quality;
  private readonly pixelCap: number;
  private readonly camWorldPos = new Vector3();
  private readonly attractTarget = new Vector3(0, 10, -18);

  constructor(canvas: HTMLCanvasElement, openWorld: OpenWorld, quality: Quality, pixelCap?: number) {
    this.quality = quality;
    this.openWorld = openWorld;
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
    this.env = new Environment(this.scene, openWorld, shadows, lowDetail);
    this.chunks = new ChunkStreamer(openWorld, shadows, lowDetail);
    this.chunks.update(WORLD.spawn.x, WORLD.spawn.z, 0, 0, true);
    this.fish = new FishRenderer(shadows);
    this.sub = new Submarine(shadows, lowDetail);
    this.effects = new Effects(lowDetail);
    this.scene.add(this.cam.rig, this.chunks.group, this.fish.group, this.sub.root, this.effects.group);

    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.post = quality === 'high' ? new Post(this.renderer, this.scene, this.cam.camera) : null;
  }

  /** Re-seeds the entire seamless open world in place without tearing down WebGL/XR. */
  resetOpenWorld(openWorld: OpenWorld, subPos: Vector3): void {
    this.openWorld = openWorld;
    this.env.setOpenWorld(openWorld, subPos.x, subPos.z);
    this.chunks.reset(openWorld, subPos.x, subPos.z);
    this.firstFrame = true;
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
    else this.cam.update(sim.sub, this.openWorld, frameDt, this.firstFrame, xrPresenting, levelHorizon);
    this.firstFrame = attract;

    this.chunks.update(sim.sub.pos.x, sim.sub.pos.z, time, this.night);
    sim.setColliders(this.chunks.colliders);

    this.env.update(this.night, sim.biomeSample, sim.sub.pos, this.cam.getWorldPos(this.camWorldPos), Math.max(0.001, frameDt));
    this.fish.update(sim.fish, frameDt);

    const effectiveNight = Math.min(1.4, this.night + (this.env.headlightScale - 0.45) * 0.65);
    this.sub.update(sim.sub, time, Math.max(0, effectiveNight), levelHorizon);
    if (this.firstPerson || xrPresenting) {
      this.sub.updateCockpitHud(sim, time);
    }
    this.effects.update(sim, this.chunks.vents, sim.currentBiome, frameDt, time, this.height * this.pixelRatio);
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

  get stats(): { calls: number; triangles: number; pixelRatio: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, pixelRatio: this.pixelRatio };
  }
}
