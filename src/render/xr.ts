import { Quaternion } from 'three';
import { deviceOrientationToQuaternion } from '../core/xrMath';
import type { World } from './world';

export type XrMode = 'off' | 'webxr' | 'gyro-stereo';

/**
 * Coordinates WebXR (`immersive-vr`) on supported mobile headsets/Android Chrome
 * and gracefully falls back to calibrated phone Gyroscope + Stereo Split-Screen on iOS/browsers without WebXR.
 */
export class XrController {
  mode: XrMode = 'off';
  nativeSupported = false;
  private session: XRSession | null = null;
  private prevFirstPerson = false;
  private gyroListener: ((e: DeviceOrientationEvent) => void) | null = null;
  private readonly rawQuat = new Quaternion();
  private readonly baseInvQuat = new Quaternion();
  private readonly finalQuat = new Quaternion();
  private hasBaseline = false;

  onStateChange?: (mode: XrMode) => void;
  onMessage?: (msg: string, kind?: '' | 'phosphor' | 'legend') => void;

  async probeNativeSupport(): Promise<boolean> {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr?.isSessionSupported) {
      this.nativeSupported = false;
      return false;
    }
    try {
      this.nativeSupported = await xr.isSessionSupported('immersive-vr');
    } catch {
      this.nativeSupported = false;
    }
    return this.nativeSupported;
  }

  get isActive(): boolean {
    return this.mode !== 'off';
  }

  async toggle(world: World, overlayRoot: HTMLElement): Promise<void> {
    if (this.isActive) {
      await this.exit(world);
      return;
    }
    await this.enter(world, overlayRoot);
  }

  async enter(world: World, overlayRoot: HTMLElement): Promise<void> {
    this.prevFirstPerson = world.isFirstPerson;

    // 1. Try native WebXR immersive-vr first when supported.
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (xr && (this.nativeSupported || (await this.probeNativeSupport()))) {
      try {
        const session = await xr.requestSession('immersive-vr', {
          optionalFeatures: ['local', 'dom-overlay'],
          domOverlay: { root: overlayRoot },
        });
        this.session = session;
        world.setFirstPerson(true);
        await world.renderer.xr.setSession(session);
        this.mode = 'webxr';
        this.onStateChange?.('webxr');
        this.onMessage?.('WebXR active. Use your 8BitDo controller or look around.', 'phosphor');
        session.addEventListener('end', () => {
          this.session = null;
          if (this.mode === 'webxr') {
            this.mode = 'off';
            world.setFirstPerson(this.prevFirstPerson);
            this.onStateChange?.('off');
          }
        });
        return;
      } catch (err) {
        console.warn('[fishslop] WebXR session fallback:', (err as Error).message);
      }
    }

    // 2. Fallback: Mobile Gyroscope + Stereo Split-Screen Cockpit XR.
    await this.requestGyroPermission();
    this.startGyro(world);
    world.setFirstPerson(true);
    world.cam.gyroActive = true;
    world.setStereo(true);
    this.mode = 'gyro-stereo';
    this.onStateChange?.('gyro-stereo');
    this.onMessage?.('Phone Stereo VR active. Move your phone to look around.', 'phosphor');
  }

  recenterGyro(): void {
    this.hasBaseline = false;
  }

  async exit(world: World): Promise<void> {
    if (this.mode === 'webxr' && this.session) {
      const s = this.session;
      this.session = null;
      try {
        await s.end();
      } catch {
        // Session may already be ended by browser.
      }
    }
    this.stopGyro();
    world.cam.gyroActive = false;
    world.setStereo(false);
    world.setFirstPerson(this.prevFirstPerson);
    this.mode = 'off';
    this.onStateChange?.('off');
  }

  private async requestGyroPermission(): Promise<void> {
    const devOri = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof devOri?.requestPermission === 'function') {
      try {
        await devOri.requestPermission();
      } catch {
        // User denied or browser blocked; stereo still works with touch/stick look.
      }
    }
  }

  private startGyro(world: World): void {
    this.stopGyro();
    this.hasBaseline = false;
    this.gyroListener = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const screenAngle = (window.screen?.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
      deviceOrientationToQuaternion(e.alpha, e.beta, e.gamma, screenAngle, this.rawQuat);
      if (!this.hasBaseline) {
        this.baseInvQuat.copy(this.rawQuat).invert();
        this.hasBaseline = true;
      }
      this.finalQuat.copy(this.baseInvQuat).multiply(this.rawQuat);
      world.cam.setGyroOrientation(this.finalQuat);
    };
    window.addEventListener('deviceorientation', this.gyroListener);
  }

  private stopGyro(): void {
    if (this.gyroListener) {
      window.removeEventListener('deviceorientation', this.gyroListener);
      this.gyroListener = null;
    }
    this.hasBaseline = false;
  }
}
