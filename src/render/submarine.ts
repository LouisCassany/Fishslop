import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group,
  LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PlaneGeometry,
  PointLight, ShaderMaterial, SphereGeometry, SpotLight, SRGBColorSpace, TorusGeometry, Vector2,
} from 'three';
import { SONAR } from '../core/config';
import type { Sim, Sub } from '../core/sim';
import { applyWorldFx, globalUniforms } from './shared';

/**
 * The player's bathyscaphe, modelled from primitives. Nose points -Z so
 * rotation.y = heading matches the simulation's convention.
 * Supports toggling to a 1st-person cockpit view with a diegetic 3D instrument console.
 */
export class Submarine {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly exterior = new Group();
  private readonly prop = new Group();
  private readonly sideProps: Group[] = [];
  private readonly cockpit = new Group();
  private readonly cockpitCanvas: HTMLCanvasElement;
  private readonly cockpitCtx: CanvasRenderingContext2D;
  private readonly cockpitTex: CanvasTexture;
  private lastCockpitDraw = -1;
  private readonly beam: Mesh;
  private readonly beamMat: ShaderMaterial;
  readonly headlight: SpotLight;
  private readonly glow: PointLight;
  private readonly navRed: MeshStandardMaterial;
  private readonly navGreen: MeshStandardMaterial;
  private readonly headlightMat: MeshStandardMaterial;
  private firstPerson = false;

  constructor(shadows: boolean, lowDetail = false) {
    const paint = applyWorldFx(new MeshPhysicalMaterial({ color: '#ff6b4a', roughness: 0.32, metalness: 0.15, clearcoat: lowDetail ? 0 : 0.8, clearcoatRoughness: 0.2 }));
    const cream = applyWorldFx(new MeshStandardMaterial({ color: '#efe6d2', roughness: 0.45, metalness: 0.1 }));
    const brass = new MeshStandardMaterial({ color: '#d9a441', roughness: 0.28, metalness: 0.95 });
    const steel = new MeshStandardMaterial({ color: '#2b3a40', roughness: 0.55, metalness: 0.7 });
    const glass = new MeshPhysicalMaterial({
      color: '#bfefff', roughness: 0.04, metalness: 0, transmission: 0, transparent: true, opacity: 0.32,
      clearcoat: lowDetail ? 0 : 1, clearcoatRoughness: 0.02, side: DoubleSide, depthWrite: false,
    });
    const darkGlass = new MeshStandardMaterial({ color: '#0b2a33', roughness: 0.1, metalness: 0.6, emissive: new Color('#0a3a44'), emissiveIntensity: 0.6 });

    // Hull: lathe profile around Y, then laid along Z.
    const pts: Vector2[] = [];
    const len = 3.9;
    const hullSteps = lowDetail ? 18 : 28;
    for (let i = 0; i <= hullSteps; i++) {
      const t = i / hullSteps;
      const nose = Math.sin(Math.min(1, t / 0.28) * Math.PI / 2);
      const tail = 1 - Math.pow(Math.max(0, (t - 0.55) / 0.45), 1.6) * 0.72;
      pts.push(new Vector2(Math.max(0.001, 1.05 * nose * tail), t * len - len * 0.5));
    }
    const hullGeo = new LatheGeometry(pts, lowDetail ? 22 : 40);
    hullGeo.rotateX(Math.PI / 2); // lathe axis Y → Z, nose (t=0) lands at -Z
    hullGeo.scale(1, 0.92, 1);
    const hull = new Mesh(hullGeo, paint);
    this.exterior.add(hull);

    // Cream belly stripe and brass bands.
    for (const [z, r, mat] of [[-0.55, 1.02, cream], [0.55, 0.97, cream], [1.2, 0.78, brass]] as const) {
      const band = new Mesh(new TorusGeometry(r, 0.05, lowDetail ? 6 : 10, lowDetail ? 24 : 48), mat);
      band.position.z = z;
      band.scale.y = 0.92;
      this.exterior.add(band);
    }

    // Glass canopy up front with a tiny pilot inside.
    const dome = new Mesh(new SphereGeometry(0.72, lowDetail ? 18 : 32, lowDetail ? 12 : 20, 0, Math.PI * 2, 0, Math.PI * 0.55), glass);
    dome.position.set(0, 0.5, -0.95);
    dome.rotation.x = -0.35;
    this.exterior.add(dome);
    const domeRim = new Mesh(new TorusGeometry(0.66, 0.06, lowDetail ? 6 : 10, lowDetail ? 22 : 40), brass);
    domeRim.position.set(0, 0.62, -0.98);
    domeRim.rotation.x = Math.PI / 2 - 0.35;
    this.exterior.add(domeRim);

    const pilot = new Group();
    const suit = new Mesh(new SphereGeometry(0.26, 12, 10), cream);
    suit.scale.set(1, 1.1, 0.9);
    const helmet = new Mesh(new SphereGeometry(0.2, 12, 10), new MeshStandardMaterial({ color: '#ffd166', roughness: 0.3, metalness: 0.2 }));
    helmet.position.y = 0.3;
    const visor = new Mesh(new SphereGeometry(0.15, 12, 8, 0, Math.PI, 0, Math.PI * 0.6), darkGlass);
    visor.position.set(0, 0.32, -0.08);
    visor.rotation.y = Math.PI;
    pilot.add(suit, helmet, visor);
    pilot.position.set(0, 0.55, -0.8);
    this.exterior.add(pilot);

    // First-person cockpit instrument console (visible only in FPV / WebXR).
    // Positioned cleanly below eye level (COCKPIT_LOCAL_EYE = 0, 0.82, -1.18) with
    // zero exterior hull geometry enabled so nothing can clip or obstruct the view.
    this.cockpitCanvas = document.createElement('canvas');
    this.cockpitCanvas.width = 256;
    this.cockpitCanvas.height = 96;
    const ctx = this.cockpitCanvas.getContext('2d');
    if (!ctx) throw new Error('E_COCKPIT_CANVAS');
    this.cockpitCtx = ctx;
    this.cockpitTex = new CanvasTexture(this.cockpitCanvas);
    this.cockpitTex.colorSpace = SRGBColorSpace;

    const dashHousing = new Mesh(new BoxGeometry(0.38, 0.13, 0.09), steel);
    dashHousing.position.set(0, 0.515, -1.96);
    dashHousing.rotation.x = -0.36;
    const dashBezel = new Mesh(new BoxGeometry(0.4, 0.014, 0.1), brass);
    dashBezel.position.set(0, 0.581, -1.945);
    dashBezel.rotation.x = -0.36;
    const dashSkirt = new Mesh(new BoxGeometry(1.5, 0.24, 0.14), steel);
    dashSkirt.position.set(0, 0.325, -1.99);
    dashSkirt.rotation.x = -0.15;
    const sillTrim = new Mesh(new BoxGeometry(1.52, 0.012, 0.15), brass);
    sillTrim.position.set(0, 0.445, -1.972);
    sillTrim.rotation.x = -0.15;
    const screenMat = new MeshBasicMaterial({ map: this.cockpitTex });
    const dashScreen = new Mesh(new PlaneGeometry(0.34, 0.105), screenMat);
    dashScreen.position.set(0, 0.525, -1.904);
    dashScreen.rotation.x = -0.36;
    this.cockpit.add(dashSkirt, sillTrim, dashHousing, dashBezel, dashScreen);
    this.cockpit.visible = false;
    this.body.add(this.cockpit);

    // Conning tower with antenna and nav lights.
    const tower = new Mesh(new CylinderGeometry(0.34, 0.46, 0.55, lowDetail ? 12 : 20), paint);
    tower.position.set(0, 1.0, 0.35);
    tower.scale.z = 1.6;
    this.exterior.add(tower);
    const hatch = new Mesh(new CylinderGeometry(0.28, 0.28, 0.08, lowDetail ? 12 : 20), brass);
    hatch.position.set(0, 1.3, 0.35);
    this.exterior.add(hatch);
    const antenna = new Mesh(new CylinderGeometry(0.018, 0.018, 0.9, 6), steel);
    antenna.position.set(0.12, 1.75, 0.6);
    this.exterior.add(antenna);
    this.navRed = new MeshStandardMaterial({ color: '#ff3b3b', emissive: new Color('#ff2020'), emissiveIntensity: 3 });
    this.navGreen = new MeshStandardMaterial({ color: '#46ff8a', emissive: new Color('#20ff60'), emissiveIntensity: 3 });
    const tip = new Mesh(new SphereGeometry(0.06, 8, 6), this.navRed);
    tip.position.set(0.12, 2.22, 0.6);
    this.exterior.add(tip);

    // Portholes.
    for (const side of [-1, 1]) {
      for (const z of [-0.1, 0.55]) {
        const ring = new Mesh(new TorusGeometry(0.2, 0.05, lowDetail ? 6 : 8, lowDetail ? 14 : 24), brass);
        ring.position.set(side * 1.0, 0.1, z);
        ring.rotation.y = Math.PI / 2;
        const pane = new Mesh(new CylinderGeometry(0.19, 0.19, 0.05, lowDetail ? 12 : 20), darkGlass);
        pane.position.copy(ring.position);
        pane.rotation.z = Math.PI / 2;
        this.exterior.add(ring, pane);
      }
      const nav = new Mesh(new SphereGeometry(0.07, 8, 6), side < 0 ? this.navRed : this.navGreen);
      nav.position.set(side * 0.98, 0.45, -0.6);
      this.exterior.add(nav);
    }

    // Tail cross-fins.
    for (let k = 0; k < 4; k++) {
      const fin = new Mesh(new BoxGeometry(0.06, 0.62, 0.7), paint);
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      fin.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 1.55);
      fin.rotation.z = a - Math.PI / 2;
      this.exterior.add(fin);
    }

    // Ducted main propeller.
    const duct = new Mesh(new CylinderGeometry(0.52, 0.46, 0.42, lowDetail ? 18 : 32, 1, true), brass);
    duct.rotation.x = Math.PI / 2;
    duct.position.z = 2.05;
    const ductMat = duct.material as MeshStandardMaterial;
    ductMat.side = DoubleSide;
    this.exterior.add(duct);
    const hub = new Mesh(new ConeGeometry(0.12, 0.35, lowDetail ? 8 : 12), steel);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 2.15;
    this.exterior.add(hub);
    for (let b = 0; b < 5; b++) {
      const blade = new Mesh(new BoxGeometry(0.1, 0.42, 0.03), brass);
      blade.position.y = 0.23;
      blade.rotation.y = 0.5;
      const holder = new Object3D();
      holder.rotation.z = (b / 5) * Math.PI * 2;
      holder.add(blade);
      this.prop.add(holder);
    }
    this.prop.position.z = 2.05;
    this.exterior.add(this.prop);

    // Side thruster pods.
    for (const side of [-1, 1]) {
      const pod = new Group();
      const shell = new Mesh(new CylinderGeometry(0.2, 0.2, 0.7, lowDetail ? 10 : 16, 1, true), paint);
      shell.rotation.x = Math.PI / 2;
      (shell.material as MeshStandardMaterial).side = DoubleSide;
      const strut = new Mesh(new BoxGeometry(0.4, 0.07, 0.25), steel);
      strut.position.x = -side * 0.3;
      const mini = new Group();
      for (let b = 0; b < 3; b++) {
        const blade = new Mesh(new BoxGeometry(0.06, 0.17, 0.02), brass);
        blade.position.y = 0.09;
        const h = new Object3D();
        h.rotation.z = (b / 3) * Math.PI * 2;
        h.add(blade);
        mini.add(h);
      }
      mini.position.z = 0.2;
      pod.add(shell, strut, mini);
      pod.position.set(side * 1.35, -0.35, 0.5);
      this.sideProps.push(mini);
      this.exterior.add(pod);
    }

    // Landing skids.
    for (const side of [-1, 1]) {
      const rail = new Mesh(new CylinderGeometry(0.05, 0.05, 2.6, 8), steel);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(side * 0.55, -1.05, 0);
      this.exterior.add(rail);
      for (const z of [-0.7, 0.7]) {
        const leg = new Mesh(new CylinderGeometry(0.04, 0.04, 0.4, 6), steel);
        leg.position.set(side * 0.5, -0.85, z);
        leg.rotation.z = side * 0.3;
        this.exterior.add(leg);
      }
    }

    // Twin headlamps and their visible beam.
    this.headlightMat = new MeshStandardMaterial({ color: '#fff7d6', emissive: new Color('#fff1b8'), emissiveIntensity: 4 });
    for (const side of [-1, 1]) {
      const lamp = new Mesh(new CylinderGeometry(0.13, 0.16, 0.12, lowDetail ? 10 : 16), this.headlightMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(side * 0.45, -0.35, -1.78);
      const bezel = new Mesh(new TorusGeometry(0.15, 0.035, 6, lowDetail ? 12 : 20), brass);
      bezel.position.copy(lamp.position);
      this.exterior.add(lamp, bezel);
    }
    this.body.add(this.exterior);

    this.beamMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { uStrength: { value: 0.3 }, uTime: globalUniforms.uTime },
      vertexShader: /* glsl */ `
        varying float vH; varying vec3 vN; varying vec3 vV;
        void main() {
          vH = uv.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = normalize(-mv.xyz);
          vN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uStrength;
        varying float vH; varying vec3 vN; varying vec3 vV;
        void main() {
          float edge = pow(clamp(abs(dot(vN, vV)), 0.0, 1.0), 2.0);
          float a = edge * pow(clamp(vH, 0.0, 1.0), 1.6) * uStrength;
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.8) * a, a);
        }`,
    });
    const beamGeo = new CylinderGeometry(0.2, 3.2, 14, lowDetail ? 12 : 24, 1, true);
    beamGeo.translate(0, -7, 0);
    this.beam = new Mesh(beamGeo, this.beamMat);
    this.beam.rotation.x = Math.PI / 2 - 0.12; // cone points down -Z, tipped slightly down
    this.beam.position.set(0, -0.35, -1.85);
    this.beam.renderOrder = 8;
    this.body.add(this.beam);

    this.headlight = new SpotLight('#fff3d1', 120, 42, 0.55, 0.55, 1.4);
    this.headlight.position.set(0, -0.3, -1.9);
    this.headlight.target.position.set(0, -2.2, -12);
    this.body.add(this.headlight, this.headlight.target);
    this.glow = new PointLight('#ffd9a8', 0.6, 2.5, 2); // cabin light for the pilot
    this.glow.position.set(0, 0.7, -0.8);
    this.exterior.add(this.glow);

    this.exterior.traverse((o) => {
      if ((o as Mesh).isMesh && (o as Mesh).material !== glass) {
        o.castShadow = shadows;
        o.receiveShadow = shadows;
      }
    });
    this.root.add(this.body);
    this.root.scale.setScalar(0.85);
  }

  setFirstPerson(on: boolean): void {
    this.firstPerson = on;
    // Hide the entire exterior hull so no mesh can ever clip or block the cockpit view.
    this.exterior.visible = !on;
    this.cockpit.visible = on;
    // Keep the headlamp cone well forward and softer in FPV so it doesn't wash out the glass.
    this.beam.position.set(0, -0.35, on ? -2.4 : -1.85);
    this.beam.visible = !on;
  }

  updateCockpitHud(sim: Sim, time: number): void {
    if (!this.cockpit.visible || time - this.lastCockpitDraw < 0.125) return;
    this.lastCockpitDraw = time;
    const ctx = this.cockpitCtx;
    const w = this.cockpitCanvas.width;
    const h = this.cockpitCanvas.height;

    ctx.fillStyle = '#04141c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(156,255,176,0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    // Mini sonar scope on left side.
    const cx = 48;
    const cy = 48;
    const r = 36;
    ctx.fillStyle = '#031812';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(156,255,176,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const sweep = (time * Math.PI) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(156,255,176,0.85)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweep - Math.PI / 2) * r, cy + Math.sin(sweep - Math.PI / 2) * r);
    ctx.stroke();

    const heading = sim.sub.heading;
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);
    const scale = r / (SONAR.passiveRange * 1.5);

    ctx.fillStyle = '#9cffb0';
    for (const f of sim.fish) {
      const dx = f.pos.x - sim.sub.pos.x;
      const dz = f.pos.z - sim.sub.pos.z;
      const px = cx + (dx * rx + dz * rz) * scale;
      const py = cy - (dx * fx + dz * fz) * scale;
      if (Math.hypot(px - cx, py - cy) < r - 3) {
        ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    }

    const vf = sim.veilfin.fish;
    if (vf && vf.highlight > 0) {
      const dx = vf.pos.x - sim.sub.pos.x;
      const dz = vf.pos.z - sim.sub.pos.z;
      const px = cx + (dx * rx + dz * rz) * scale;
      const py = cy - (dx * fx + dz * fz) * scale;
      ctx.fillStyle = '#ff8fd0';
      ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
    }

    // Center sub triangle.
    ctx.fillStyle = '#ff6b4a';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 4);
    ctx.lineTo(cx + 3.5, cy + 3.5);
    ctx.lineTo(cx - 3.5, cy + 3.5);
    ctx.closePath();
    ctx.fill();

    // Right side instrument readouts with generous top/bottom padding.
    const deg = Math.round(((-sim.sub.heading * 180) / Math.PI + 360) % 360) % 360;
    const depth = Math.max(0, Math.round(40 - sim.sub.pos.y));
    ctx.font = 'bold 12px monospace';
    ctx.fillStyle = '#e0a93b';
    ctx.fillText(`COINS ${Math.floor(sim.coins)}`, 98, 22);

    ctx.fillStyle = '#9cffb0';
    ctx.font = '11px monospace';
    ctx.fillText(`DEPTH ${depth}M  HDG ${String(deg).padStart(3, '0')}`, 98, 42);

    const full = Math.floor(sim.hopper);
    ctx.fillStyle = full > 0 ? '#ff6b4a' : '#86a3a2';
    ctx.fillText(`FOOD  ${full}/${sim.hopperCapacity}`, 98, 62);

    ctx.fillStyle = sim.sonarCooldown > 0 ? '#86a3a2' : '#9cffb0';
    ctx.fillText(sim.sonarCooldown > 0 ? `SONAR ${sim.sonarCooldown.toFixed(1)}S` : 'SONAR READY', 98, 82);

    this.cockpitTex.needsUpdate = true;
  }

  update(sub: Sub, time: number, night: number, levelHorizon = false): void {
    this.root.position.copy(sub.pos);
    this.root.rotation.set(0, sub.heading, 0);
    // Keep cockpit horizon completely level in WebXR / gyro stereo to avoid motion sickness;
    // otherwise match ChaseCamera rig pitch/bank identically with zero bob.
    if (this.firstPerson && levelHorizon) {
      this.body.rotation.set(0, 0, 0, 'YXZ');
      this.body.position.y = 0;
    } else if (this.firstPerson) {
      this.body.rotation.set(sub.pitch * 0.4, 0, sub.bank * 0.3, 'YXZ');
      this.body.position.y = 0;
    } else {
      this.body.rotation.set(sub.pitch, 0, sub.bank, 'YXZ');
      this.body.position.y = Math.sin(time * 1.4) * 0.06;
    }
    this.prop.rotation.z = sub.prop;
    for (const p of this.sideProps) p.rotation.z = -sub.prop * 1.4;
    const blink = Math.sin(time * 3) > 0.6 ? 1 : 0.15;
    this.navRed.emissiveIntensity = 1 + 3 * blink;
    this.navGreen.emissiveIntensity = 1 + 3 * blink;
    this.headlight.intensity = 60 + night * 260;
    this.beamMat.uniforms.uStrength.value = 0.1 + night * 0.35;
    this.headlightMat.emissiveIntensity = 2.5 + night * 3;
    this.glow.intensity = 0.4 + night * 1.2;
  }
}
