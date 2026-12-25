import { Group, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { RENDER, WORLD } from '../core/config';
import type { Sub } from '../core/sim';
import type { TerrainSampler } from '../core/terrain';
import { clampFpvLook, computeCockpitEyeWorld } from '../core/xrMath';

/**
 * Dual-mode camera rig supporting 3rd-person orbiting chase, 1st-person submarine cockpit,
 * WebXR headset pose inside `rig`, and mobile gyroscope head tracking.
 */
export class ChaseCamera {
  readonly rig = new Group();
  readonly camera: PerspectiveCamera;
  yaw = 0;
  pitch = 0.28;
  distance: number = RENDER.cameraDistance;
  firstPerson = false;
  fpvYaw = 0;
  fpvPitch = -0.04;
  gyroActive = false;
  private readonly gyroQuat = new Quaternion();
  private subHeading = 0;
  private idle = 10;
  private readonly target = new Vector3();
  private readonly desired = new Vector3();

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(RENDER.fov, aspect, 0.08, 900);
    this.rig.add(this.camera);
  }

  setFirstPerson(on: boolean): void {
    this.firstPerson = on;
    if (on) {
      this.fpvYaw = 0;
      this.fpvPitch = -0.04;
    } else {
      this.yaw = this.subHeading;
      this.camera.rotation.set(0, 0, 0);
      this.rig.position.set(0, 0, 0);
      this.rig.quaternion.identity();
    }
  }

  setGyroOrientation(q: Quaternion): void {
    this.gyroQuat.copy(q);
  }

  get steerYaw(): number {
    if (!this.firstPerson) return this.yaw;
    if (this.gyroActive) return this.subHeading;
    return this.subHeading + this.fpvYaw;
  }

  orbit(dx: number, dy: number): void {
    if (this.firstPerson) {
      if (this.gyroActive) return;
      const clamped = clampFpvLook(this.fpvYaw - dx * 0.0045, this.fpvPitch - dy * 0.004);
      this.fpvYaw = clamped.yaw;
      this.fpvPitch = clamped.pitch;
      this.idle = 0;
      return;
    }
    this.yaw -= dx * 0.0055;
    this.pitch = Math.max(-0.35, Math.min(1.25, this.pitch + dy * 0.0045));
    this.idle = 0;
  }

  zoom(delta: number): void {
    if (this.firstPerson) return;
    this.distance = Math.max(
      RENDER.cameraMinDistance,
      Math.min(RENDER.cameraMaxDistance, this.distance * (1 + delta * 0.001)),
    );
  }

  getWorldPos(out: Vector3): Vector3 {
    this.rig.updateMatrixWorld();
    return this.camera.getWorldPosition(out);
  }

  update(sub: Sub, terrain: TerrainSampler, dt: number, snap = false, xrPresenting = false, levelHorizon = false): void {
    this.subHeading = sub.heading;
    this.idle += dt;

    if (this.firstPerson || xrPresenting) {
      const useLevel = levelHorizon || xrPresenting || this.gyroActive;
      computeCockpitEyeWorld(sub.pos, sub.heading, useLevel ? 0 : sub.pitch, useLevel ? 0 : sub.bank, this.target);
      // Lock rig directly to the cockpit eye with zero lerp so the console never lags or clips.
      this.rig.position.copy(this.target);
      if (useLevel) {
        this.rig.rotation.set(0, sub.heading, 0, 'YXZ');
      } else {
        this.rig.rotation.set(sub.pitch * 0.4, sub.heading, sub.bank * 0.3, 'YXZ');
      }

      if (xrPresenting) {
        // WebXR drives this.camera pose directly inside this.rig.
        return;
      }

      this.camera.position.set(0, 0, 0);
      if (this.gyroActive) {
        this.camera.quaternion.slerp(this.gyroQuat, 1 - Math.exp(-dt * 18));
        return;
      }

      const moving = Math.hypot(sub.vel.x, sub.vel.z) > 1.2;
      if (this.idle > 1.2 && moving) {
        this.fpvYaw += (0 - this.fpvYaw) * Math.min(1, dt * 1.8);
      }
      this.camera.rotation.set(this.fpvPitch, this.fpvYaw, 0, 'YXZ');
      return;
    }

    // 3rd-person chase rig.
    this.rig.position.set(0, 0, 0);
    this.rig.quaternion.identity();
    const moving = Math.hypot(sub.vel.x, sub.vel.z) > 1.2;
    if (this.idle > 1.6 && moving) {
      let d = sub.heading - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 1.2);
    }
    this.target.copy(sub.pos).setY(sub.pos.y + 0.9);
    const cp = Math.cos(this.pitch);
    this.desired.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance,
    );
    const floor = terrain.heightAt(this.desired.x, this.desired.z) + 1;
    if (this.desired.y < floor) this.desired.y = floor;
    this.desired.y = Math.min(this.desired.y, WORLD.surfaceY - 0.8);
    if (snap) this.camera.position.copy(this.desired);
    else this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 7));
    this.camera.lookAt(this.target);
  }

  /** Slow cinematic orbit for the title screen. */
  attract(time: number, center: Vector3): void {
    this.rig.position.set(0, 0, 0);
    this.rig.quaternion.identity();
    const a = time * 0.05;
    this.camera.position.set(center.x + Math.sin(a) * 26, center.y + 9 + Math.sin(time * 0.1) * 2, center.z + Math.cos(a) * 26);
    this.camera.lookAt(center.x, center.y - 2, center.z);
    this.yaw = a;
  }
}
