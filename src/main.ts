import './style.css';
import { Audio } from './audio/audio';
import { BIOME_BLUEPRINTS } from './core/biomes';
import { SIM, STORAGE_KEYS, SUB } from './core/config';
import { OpenWorld } from './core/openWorld';
import { idleInput, Sim, type GameEvent } from './core/sim';
import { Input, type Action } from './input/input';
import { World, type Quality } from './render/world';
import { XrController } from './render/xr';
import { Hud } from './ui/hud';
import { bindTouch } from './ui/touch';

type Mode = 'title' | 'playing' | 'paused';
interface Settings { night: boolean; muted: boolean; touch?: boolean }

const el = <T extends HTMLElement>(id: string): T => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`E_DOM_MISSING: #${id}`);
  return e as T;
};

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function loadSettings(): Settings {
  try {
    const raw = storage()?.getItem(STORAGE_KEYS.settings);
    const s = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
    return {
      night: s.night === true,
      muted: s.muted === true,
      touch: typeof s.touch === 'boolean' ? s.touch : undefined,
    };
  } catch {
    return { night: false, muted: false };
  }
}

function saveSettings(s: Settings): void {
  try {
    storage()?.setItem(STORAGE_KEYS.settings, JSON.stringify(s));
  } catch (err) {
    console.error('[fishslop] E_SETTINGS_WRITE', (err as Error).name);
  }
}

function webglAvailable(): { ok: boolean; software: boolean } {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return { ok: false, software: false };
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { ok: true, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) };
  } catch {
    return { ok: false, software: false };
  }
}

function pickQuality(software: boolean): Quality {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'low' || q === 'high') return q;
  if (software) return 'low';
  const isMobile =
    window.matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024);
  return isMobile ? 'low' : 'high';
}

function detectTouchDefault(settings: Settings): boolean {
  const param = new URLSearchParams(location.search).get('touch');
  if (param === '1' || param === 'true') return true;
  if (param === '0' || param === 'false') return false;
  if (typeof settings.touch === 'boolean') return settings.touch;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(any-pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024)
  );
}

function parseSeed(params: URLSearchParams): number {
  const raw = params.get('seed');
  if (raw !== null && /^-?\d+$/.test(raw.trim())) {
    return Number.parseInt(raw.trim(), 10) | 0;
  }
  return 4242;
}

function boot(): void {
  const gl = webglAvailable();
  if (!gl.ok) {
    el('webgl-error').hidden = false;
    el<HTMLButtonElement>('btn-dive').textContent = 'WebGL unavailable';
    console.error('[fishslop] E_WEBGL_UNAVAILABLE');
    return;
  }

  const params = new URLSearchParams(location.search);
  const quality = pickQuality(gl.software);
  const lowDetail = quality === 'low';
  const settings = loadSettings();

  let openWorld = new OpenWorld(parseSeed(params));
  let sim = new Sim(openWorld, lowDetail);

  const canvas = el<HTMLCanvasElement>('scene');
  const scale = Number(params.get('scale'));
  const world = new World(canvas, openWorld, quality, scale >= 0.2 && scale <= 2 ? scale : undefined);
  world.setNight(settings.night);

  const audio = new Audio();
  audio.setMuted(settings.muted);
  audio.setBiomeTone(sim.currentBiome.droneHz);
  const hud = new Hud();
  const xr = new XrController();
  void xr.probeNativeSupport();

  const worldFade = el('world-fade');

  let mode: Mode = 'title';
  const setMode = (next: Mode) => {
    mode = next;
    document.body.dataset.state = next;
  };
  setMode('title');

  let touchMode = detectTouchDefault(settings);
  let manualTouchOverride = typeof settings.touch === 'boolean';
  const touchBtn = el('btn-touch');
  const pauseTouchBtn = el<HTMLButtonElement>('btn-pause-touch');
  const syncTouchMode = () => {
    document.body.dataset.touch = String(touchMode);
    touchBtn.setAttribute('aria-pressed', String(touchMode));
    touchBtn.setAttribute('aria-label', touchMode ? 'Hide touch controls' : 'Show touch controls');
    pauseTouchBtn.textContent = `Touch controls: ${touchMode ? 'On' : 'Off'}`;
  };
  syncTouchMode();

  let time = 0;
  let acc = 0;
  let transitioning = false;

  // ---------------------------------------------------------------- compass modal
  const compassModal = el('compass-modal');
  const compassGrid = el('compass-grid');
  const compassSeed = el('compass-seed');

  const renderCompass = () => {
    const cruiseSpeed = SUB.thrust / SUB.drag; // ~9 m/s
    const nearby = sim.getNearbyBiomes(BIOME_BLUEPRINTS.length);
    compassSeed.textContent = `Ocean #${Math.abs(openWorld.seed)} · ${sim.discoveredBiomes.size}/${BIOME_BLUEPRINTS.length} explored`;
    compassGrid.innerHTML = nearby.map((d) => {
      const visited = sim.discoveredBiomes.has(d.biome.id);
      const isCurrent = d.biome.id === sim.currentBiome.id;
      const dist = Math.round(d.dist);
      const eta = Math.max(1, Math.round(d.dist / cruiseSpeed));
      const etaLabel = isCurrent ? 'Here now' : `${d.cardinal} ${dist}m · ~${eta}s`;
      return `
        <div class="compass-card${isCurrent ? ' current' : ''}${visited ? ' visited' : ''}">
          <div class="compass-card-top">
            <span class="compass-swatch" style="background:${d.biome.swatch};border-color:${d.biome.accent}"></span>
            <span class="compass-bearing">${isCurrent ? 'HERE' : `${d.cardinal} ${Math.round(d.bearingDeg)}°`}</span>
          </div>
          <h3>${d.biome.label}</h3>
          <p>${d.biome.tagline}</p>
          <div class="compass-meta">
            <span>${etaLabel}</span>
            ${visited ? '<span class="compass-check">Visited</span>' : '<span>Uncharted</span>'}
          </div>
        </div>
      `;
    }).join('');
  };

  const openCompass = () => {
    if (mode !== 'playing') return;
    closePadModal();
    audio.click();
    input.enabled = false;
    input.clear();
    renderCompass();
    compassModal.hidden = false;
    el('btn-compass-close').focus();
  };

  const closeCompass = () => {
    if (compassModal.hidden) return;
    compassModal.hidden = true;
    if (mode === 'playing' && padModal.hidden) input.enabled = true;
    canvas.focus?.();
  };

  el('btn-compass').addEventListener('click', () => (compassModal.hidden ? openCompass() : closeCompass()));
  el('btn-compass-close').addEventListener('click', closeCompass);

  const generateNewOcean = () => {
    if (transitioning || mode === 'title') return;
    transitioning = true;
    closeCompass();
    closePadModal();
    if (mode === 'paused') resume();
    audio.click();
    input.clear();
    worldFade.classList.add('active');
    window.setTimeout(() => {
      const nextSeed = ((Math.random() * 999999) | 0) + 1;
      openWorld = new OpenWorld(nextSeed);
      sim = new Sim(openWorld, lowDetail);
      world.resetOpenWorld(openWorld, sim.sub.pos);
      audio.setBiomeTone(sim.currentBiome.droneHz);
      hud.update(sim);
      worldFade.classList.remove('active');
      transitioning = false;
      hud.toast(`Charted new ocean <b>#${nextSeed}</b>. Seven biomes surround you.`, 'accent', 4200);
    }, 320);
  };

  el('btn-new-world').addEventListener('click', generateNewOcean);
  el('btn-compass-new').addEventListener('click', generateNewOcean);

  // ---------------------------------------------------------------- controller modal
  const padModal = el('pad-modal');
  const padStatus = el('pad-status');
  const padBtnDesktop = el('btn-gamepad');
  const padBtnMobile = el('btn-gamepad-mobile');

  const syncGamepadUi = (connectedId: string | null) => {
    const active = Boolean(connectedId);
    for (const btn of [padBtnDesktop, padBtnMobile]) {
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('aria-label', active ? `Controller connected: ${connectedId}` : 'Bluetooth controller setup');
    }
    if (connectedId) {
      padStatus.textContent = `Connected: ${connectedId}`;
      padStatus.classList.add('connected');
    } else {
      padStatus.textContent = 'No controller detected yet. Pair your 8BitDo controller in your device Bluetooth settings (X-Input or D-Input mode), then press any button.';
      padStatus.classList.remove('connected');
    }
  };

  const openPadModal = () => {
    if (mode !== 'playing') return;
    closeCompass();
    audio.click();
    input.enabled = false;
    input.clear();
    const found = input.gamepad.refreshActive();
    syncGamepadUi(found?.id ?? null);
    padModal.hidden = false;
    el('btn-pad-close').focus();
  };

  const closePadModal = () => {
    if (padModal.hidden) return;
    padModal.hidden = true;
    if (mode === 'playing' && compassModal.hidden) input.enabled = true;
    canvas.focus?.();
  };

  padBtnDesktop.addEventListener('click', openPadModal);
  padBtnMobile.addEventListener('click', openPadModal);
  el('btn-pad-close').addEventListener('click', closePadModal);
  el('btn-pad-scan').addEventListener('click', () => {
    const found = input.gamepad.refreshActive();
    syncGamepadUi(found?.id ?? null);
    hud.toast(found ? `Controller ready: ${found.id}` : 'No controller seen yet — press a button on your 8BitDo pad.');
  });

  // ---------------------------------------------------------------- modes
  const title = el('title');
  const pauseScreen = el('pause');
  const diveBtn = el<HTMLButtonElement>('btn-dive');

  diveBtn.disabled = false;
  diveBtn.textContent = 'Begin dive';

  function dive(skipFade = false): void {
    if (mode !== 'title') return;
    if (!skipFade) {
      audio.start();
      audio.click();
    }
    diveBtn.blur();
    if (skipFade) {
      title.hidden = true;
    } else {
      title.classList.add('leaving');
      window.setTimeout(() => { title.hidden = true; }, 700);
    }
    hud.root.hidden = false;
    setMode('playing');
    input.enabled = true;
    hud.update(sim);
    if (!skipFade) {
      if (input.gamepad.connected) {
        hud.toast(`Controller ready. <b>Y</b> for cockpit view · <b>Select</b> for compass.`, 'accent', 5200);
      } else if (touchMode) {
        hud.toast('Sail any direction — a new biome lies ~30 seconds away.', 'accent', 5000);
      } else {
        hud.toast('Sail any direction — <b>B</b> opens the biome compass, <b>V</b> toggles cockpit.', 'accent', 5200);
      }
    }
  }

  function pause(): void {
    if (mode !== 'playing') return;
    closeCompass();
    closePadModal();
    if (xr.isActive) void xr.exit(world);
    setMode('paused');
    input.enabled = false;
    input.clear();
    audio.suspend();
    const distKm = sim.distanceTraveled >= 1000
      ? `${(sim.distanceTraveled / 1000).toFixed(2)} km`
      : `${Math.round(sim.distanceTraveled)} m`;
    el('stats').innerHTML = [
      ['Current biome', sim.currentBiome.label],
      ['Discovered', `${sim.discoveredBiomes.size} / ${BIOME_BLUEPRINTS.length}`],
      ['Distance sailed', distKm],
      ['Ocean seed', `#${Math.abs(openWorld.seed)}`],
      ['Wildlife near', `${sim.speciesHereCount} species`],
      ['Time underwater', `${Math.max(1, Math.floor(sim.playTime / 60))} min`],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    pauseScreen.hidden = false;
    el('btn-resume').focus();
  }

  function resume(): void {
    if (mode !== 'paused') return;
    pauseScreen.hidden = true;
    setMode('playing');
    input.enabled = true;
    audio.resume();
  }

  el('btn-reset').addEventListener('click', () => {
    generateNewOcean();
  });

  diveBtn.addEventListener('click', () => dive(false));
  el('btn-resume').addEventListener('click', resume);
  el('btn-pause').addEventListener('click', pause);

  const viewBtn = el('btn-view');
  const xrBtn = el('btn-xr');
  const xrBar = el('xr-bar');
  const nightBtn = el('btn-night');
  const soundBtn = el('btn-sound');

  const syncViewUi = () => {
    const fpv = world.isFirstPerson;
    viewBtn.setAttribute('aria-pressed', String(fpv));
    viewBtn.setAttribute('aria-label', fpv ? 'Switch to 3rd-person view' : 'Switch to 1st-person cockpit');
  };

  const toggleView = () => {
    if (mode !== 'playing') return;
    const next = !world.isFirstPerson;
    world.setFirstPerson(next);
    syncViewUi();
    audio.click();
    hud.toast(next ? '1st-person cockpit view.' : '3rd-person chase view.');
  };

  viewBtn.addEventListener('click', toggleView);
  syncViewUi();

  xr.onMessage = (msg, kind) => hud.toast(msg, kind ? 'accent' : '', 4500);
  xr.onStateChange = (xrMode) => {
    document.body.dataset.xr = xrMode;
    xrBtn.setAttribute('aria-pressed', String(xrMode !== 'off'));
    xrBar.hidden = xrMode !== 'gyro-stereo';
    syncViewUi();
    if (xrMode === 'webxr') {
      world.renderer.setAnimationLoop((now) => stepLoop(now, true));
    } else {
      world.renderer.setAnimationLoop(null);
      last = performance.now();
      scheduleStandardLoop();
    }
  };

  xrBtn.addEventListener('click', () => {
    if (mode !== 'playing') return;
    audio.start();
    audio.click();
    void xr.toggle(world, el('app'));
  });
  el('btn-xr-exit').addEventListener('click', () => void xr.exit(world));
  el('btn-xr-recenter').addEventListener('click', () => {
    xr.recenterGyro();
    hud.toast('Head orientation recentered.');
  });

  const syncToggles = () => {
    nightBtn.setAttribute('aria-pressed', String(settings.night));
    nightBtn.setAttribute('aria-label', settings.night ? 'Switch to day' : 'Switch to night');
    soundBtn.classList.toggle('muted', settings.muted);
    soundBtn.setAttribute('aria-label', settings.muted ? 'Unmute sound' : 'Mute sound');
  };
  const toggleNight = () => {
    settings.night = !settings.night;
    world.setNight(settings.night);
    saveSettings(settings);
    syncToggles();
  };
  const toggleMute = () => {
    settings.muted = !settings.muted;
    audio.setMuted(settings.muted);
    saveSettings(settings);
    syncToggles();
  };
  const toggleTouch = () => {
    touchMode = !touchMode;
    manualTouchOverride = true;
    settings.touch = touchMode;
    saveSettings(settings);
    syncTouchMode();
    if (!touchMode) input.clear();
  };
  nightBtn.addEventListener('click', toggleNight);
  soundBtn.addEventListener('click', toggleMute);
  touchBtn.addEventListener('click', toggleTouch);
  pauseTouchBtn.addEventListener('click', toggleTouch);
  syncToggles();

  // Unlock WebAudio on the first real interaction if started via ?autostart=1 or iOS Safari.
  const unlockAudio = () => {
    if (!audio.ready) audio.start();
  };
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', (e) => {
    unlockAudio();
    if (mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active !== diveBtn) return;
      e.preventDefault();
      dive(false);
    }
  });

  // ---------------------------------------------------------------- input
  const onAction = (a: Action) => {
    switch (a) {
      case 'compass':
        if (compassModal.hidden) openCompass();
        else closeCompass();
        break;
      case 'new-world':
        if (mode !== 'title') generateNewOcean();
        break;
      case 'pause':
        if (!padModal.hidden) closePadModal();
        else if (!compassModal.hidden) closeCompass();
        else if (mode === 'playing') pause();
        else if (mode === 'paused') resume();
        break;
      case 'night': if (mode !== 'title') toggleNight(); break;
      case 'mute': toggleMute(); break;
      case 'view': if (mode === 'playing') toggleView(); break;
      case 'confirm':
        if (mode === 'title') dive(false);
        else if (!padModal.hidden) closePadModal();
        else if (!compassModal.hidden) closeCompass();
        else if (mode === 'paused') resume();
        break;
    }
  };
  const input = new Input(canvas, onAction, (dx, dy) => world.cam.orbit(dx, dy), (d) => world.cam.zoom(d));
  input.onTouchDetected = () => {
    if (!manualTouchOverride && !touchMode) {
      touchMode = true;
      syncTouchMode();
    }
  };
  input.gamepad.onConnectionChange = (pad) => {
    syncGamepadUi(pad?.id ?? null);
    if (pad) {
      hud.toast(`Bluetooth controller connected: <b>${pad.id}</b>`, 'accent', 4500);
    } else {
      hud.toast('Controller disconnected.');
    }
  };
  syncGamepadUi(input.gamepad.refreshActive()?.id ?? null);
  bindTouch(input);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      input.clear();
      if (mode === 'playing') pause();
    }
  });

  let contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
  });

  // ---------------------------------------------------------------- events → feedback
  const handle = (e: GameEvent) => {
    if (e.type === 'biome-enter') {
      audio.setBiomeTone(e.biome.droneHz);
      audio.biomeChime(e.biome.droneHz, e.firstVisit);
      input.gamepad.rumble(e.firstVisit ? 220 : 120, e.firstVisit ? 0.35 : 0.18, 0.15);
      hud.toast(
        e.firstVisit
          ? `Discovered <b>${e.biome.label}</b> — ${e.biome.tagline}`
          : `Entered <b>${e.biome.label}</b>`,
        'accent',
        4800,
      );
      if (!compassModal.hidden) renderCompass();
    }
  };

  // ---------------------------------------------------------------- loop
  const resize = () => {
    const vv = window.visualViewport;
    const w = vv ? Math.round(vv.width) : window.innerWidth;
    const h = vv ? Math.round(vv.height) : window.innerHeight;
    world.resize(w, h);
    if (mode === 'title' || mode === 'paused') {
      world.render(sim, 0, time, mode === 'title');
    }
  };
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));
  resize();
  if (!gl.software) world.compile();

  let last = performance.now();
  let hudTimer = 0;
  let rafId = 0;
  let timerId = 0;
  const idle = idleInput();

  const afterDraw = (cb: () => void) => {
    const glCtx = world.renderer.getContext() as WebGL2RenderingContext;
    const sync = glCtx.fenceSync?.(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      timerId = window.setTimeout(cb, 80);
      return;
    }
    glCtx.flush();
    const poll = () => {
      const state = glCtx.getSyncParameter(sync, glCtx.SYNC_STATUS);
      if (state === glCtx.UNSIGNALED) {
        timerId = window.setTimeout(poll, 5);
      } else {
        glCtx.deleteSync(sync);
        timerId = window.setTimeout(cb, 80);
      }
    };
    timerId = window.setTimeout(poll, 5);
  };

  const scheduleStandardLoop = () => {
    if (xr.mode === 'webxr') return;
    if (gl.software) afterDraw(() => stepLoop(performance.now(), false));
    else rafId = requestAnimationFrame((t) => stepLoop(t, false));
  };

  const stepLoop = (now: number, fromXr: boolean) => {
    const dt = Math.min((now - last) / 1000, SIM.maxFrameDelta);
    last = now;

    if (contextLost) {
      if (!fromXr) scheduleStandardLoop();
      return;
    }

    if (mode === 'title' || mode === 'paused' || !compassModal.hidden || !padModal.hidden) {
      input.pollMenuGamepad();
    }

    if (mode === 'paused') {
      world.render(sim, 0, time, false);
      if (!fromXr) scheduleStandardLoop();
      return;
    }

    time += dt;
    acc += dt;
    while (acc >= SIM.step) {
      const inp = mode === 'playing' ? input.poll(world.cam.steerYaw, (x, y) => world.cam.orbit(x, y), SIM.step) : idle;
      sim.step(inp, SIM.step, mode !== 'playing');
      acc -= SIM.step;
    }

    const events = sim.drainEvents();
    if (mode === 'playing') for (const e of events) handle(e);

    world.render(sim, dt, time, mode === 'title');

    if (mode === 'playing') {
      audio.tick(dt, sim.sub.vel.length(), sim.sub.boosting);
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 1 / 12;
        hud.update(sim);
      }
    }

    if (!fromXr) scheduleStandardLoop();
  };

  void rafId;
  void timerId;
  rafId = requestAnimationFrame((t) => stepLoop(t, false));
  if (params.get('autostart') === '1') dive(true);

  const teleport = (x: number, z: number) => {
    const viewZ = z + 26;
    const floor = openWorld.heightAt(x, viewZ);
    sim.sub.pos.set(x, Math.max(floor + 9, 14), viewZ);
    sim.sub.heading = 0;
    sim.sub.vel.set(0, 0, 0);
    // Re-center streamed chunks synchronously & seed native wildlife for immediate inspection.
    world.chunks.update(x, viewZ, time, world.isNight ? 1 : 0, true);
    sim.setColliders(world.chunks.colliders);
    const sample = openWorld.sampleBiome(x, z);
    sim.biomeSample = sample;
    sim.currentBiome = sample.primary;
    sim.discoveredBiomes.add(sample.primary.id);
    sim.fish = [];
    // Populate local wildlife around the new coordinate.
    for (let i = 0; i < sim.maxFish; i++) {
      sim.step(idle, SIM.step, true);
    }
    audio.setBiomeTone(sample.primary.droneHz);
    hud.update(sim);
    if (!compassModal.hidden) renderCompass();
  };

  (window as unknown as { __fishslop: unknown }).__fishslop = {
    get sim() { return sim; },
    get world() { return world; },
    get openWorld() { return openWorld; },
    get mode() { return mode; },
    get quality() { return world.quality; },
    get render() { return world.stats; },
    get night() { return world.isNight; },
    get touchMode() { return touchMode; },
    get firstPerson() { return world.isFirstPerson; },
    get xrMode() { return xr.mode; },
    get gamepad() { return input.gamepad.connected; },
    teleport,
  };
}

try {
  boot();
} catch (err) {
  console.error('[fishslop] E_BOOT', err);
  const e = document.getElementById('webgl-error');
  if (e) {
    e.hidden = false;
    e.textContent = 'The ocean failed to load. Reload the page to try again.';
  }
}
