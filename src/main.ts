import './style.css';
import { Audio } from './audio/audio';
import { SIM, STORAGE_KEYS, TIERS, VEILFIN, type UpgradeId } from './core/config';
import { generateLayout } from './core/layout';
import { createLocalStore } from './core/save';
import { idleInput, Sim, type GameEvent } from './core/sim';
import { getSpecies } from './core/species';
import { Terrain } from './core/terrain';
import { Input, type Action } from './input/input';
import { World, type Quality } from './render/world';
import { XrController } from './render/xr';
import { fmt, Hud } from './ui/hud';
import { Shop } from './ui/shop';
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

function boot(): void {
  const gl = webglAvailable();
  if (!gl.ok) {
    el('webgl-error').hidden = false;
    el<HTMLButtonElement>('btn-dive').textContent = 'WebGL unavailable';
    console.error('[fishslop] E_WEBGL_UNAVAILABLE');
    return;
  }

  const terrain = new Terrain();
  const layout = generateLayout(terrain);
  const store = createLocalStore(STORAGE_KEYS.save, storage());
  const saved = store.load();
  let sim = saved ? Sim.fromSave(terrain, layout.colliders, saved) : Sim.newGame(terrain, layout.colliders);
  const settings = loadSettings();

  const canvas = el<HTMLCanvasElement>('scene');
  const params = new URLSearchParams(location.search);
  const scale = Number(params.get('scale'));
  const world = new World(canvas, terrain, layout, pickQuality(gl.software), scale >= 0.2 && scale <= 2 ? scale : undefined);
  world.setNight(settings.night);

  const audio = new Audio();
  audio.setMuted(settings.muted);
  const hud = new Hud();
  const xr = new XrController();
  void xr.probeNativeSupport();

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
  let autosave: number = SIM.autosaveInterval;
  const tips = { coinSeen: false, shopHinted: false };
  let returning = saved !== null;
  const growToastAt = new Map<string, number>();

  const persist = () => {
    if (mode === 'title' && !saved) return;
    store.save(sim.toSave());
  };

  // ---------------------------------------------------------------- shop
  const shop = new Shop(
    (id) => {
      const r = sim.buySpecies(id);
      if (r.ok) persist();
      else hud.toast(r.reason === 'full' ? 'The reef is full.' : 'Not enough coins yet.');
    },
    (id: UpgradeId) => {
      const r = sim.buyUpgrade(id);
      if (r.ok) persist();
    },
    () => closeShop(),
  );

  function openShop(): void {
    if (mode !== 'playing') return;
    audio.click();
    input.enabled = false;
    input.clear();
    shop.open(sim);
  }

  function closeShop(): void {
    if (!shop.isOpen) return;
    shop.close();
    if (mode === 'playing' && padModal.hidden) input.enabled = true;
    canvas.focus?.();
  }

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
    closeShop();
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
    if (mode === 'playing' && !shop.isOpen) input.enabled = true;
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
  const newBtn = el<HTMLButtonElement>('btn-new');

  function refreshTitle(): void {
    const hasSave = returning;
    diveBtn.disabled = false;
    diveBtn.textContent = hasSave ? 'Continue dive' : 'Dive in';
    newBtn.hidden = !hasSave;
    const note = el('save-note');
    note.hidden = !hasSave;
    note.textContent = hasSave ? `${sim.fish.length} fish · ${fmt(sim.coins)} coins · ${TIERS[sim.tier].name}` : '';
  }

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
    if (!returning) {
      if (input.gamepad.connected) {
        hud.toast(`Controller ready (${input.gamepad.connected.id}). Press <b>Y</b> for cockpit view.`, 'phosphor', 5500);
      } else if (touchMode) {
        hud.toast('Hold <b>Feed</b> to drop food. Hungry fish come to you.', '', 6000);
        window.setTimeout(() => hud.toast('Swipe screen to look, pinch to zoom. Tap the eye icon for cockpit view.', '', 5000), 2500);
      } else {
        hud.toast('Hold <b>Space</b> to drop food. Press <b>V</b> for 1st-person cockpit.', '', 6000);
        window.setTimeout(() => hud.toast('Drag to look around. <b>E</b> / <b>Q</b> to rise and dive.', '', 5000), 2500);
      }
    } else {
      hud.toast(`Welcome back. ${sim.fish.length} fish are waiting.`);
    }
  }

  function newReef(): void {
    store.clear();
    returning = false;
    sim = Sim.newGame(terrain, layout.colliders);
    tips.coinSeen = false;
    tips.shopHinted = false;
  }

  function pause(): void {
    if (mode !== 'playing') return;
    closeShop();
    closePadModal();
    if (xr.isActive) void xr.exit(world);
    setMode('paused');
    input.enabled = false;
    input.clear();
    persist();
    audio.suspend();
    const s = sim.stats;
    el('stats').innerHTML = [
      ['Coins banked', fmt(sim.totalEarned)],
      ['Residents', String(sim.fish.length)],
      ['Pellets dropped', fmt(s.pelletsDropped)],
      ['Veilfins fed', String(s.veilfinsFed)],
      ['Reef', TIERS[sim.tier].name],
      ['Time underwater', `${Math.floor(s.playTime / 60)} min`],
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

  const resetBtn = el<HTMLButtonElement>('btn-reset');
  let resetArmed = false;
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'Tap again to erase this reef';
      window.setTimeout(() => { resetArmed = false; resetBtn.textContent = 'Start a new reef'; }, 3500);
      return;
    }
    resetArmed = false;
    resetBtn.textContent = 'Start a new reef';
    newReef();
    resume();
    hud.toast('Fresh reef. Six tetras and two clownfish are yours.');
  });

  diveBtn.addEventListener('click', () => dive(false));
  newBtn.addEventListener('click', () => {
    newReef();
    refreshTitle();
    dive(false);
  });
  el('btn-resume').addEventListener('click', resume);
  el('btn-dock').addEventListener('click', () => (shop.isOpen ? closeShop() : openShop()));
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

  xr.onMessage = (msg, kind) => hud.toast(msg, kind ?? '', 4500);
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
      case 'shop':
        if (shop.isOpen) closeShop();
        else openShop();
        break;
      case 'pause':
        if (!padModal.hidden) closePadModal();
        else if (shop.isOpen) closeShop();
        else if (mode === 'playing') pause();
        else if (mode === 'paused') resume();
        break;
      case 'night': if (mode !== 'title') toggleNight(); break;
      case 'mute': toggleMute(); break;
      case 'view': if (mode === 'playing') toggleView(); break;
      case 'sonar': input.queueSonar(); break;
      case 'confirm':
        if (mode === 'title') dive(false);
        else if (!padModal.hidden) closePadModal();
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
      hud.toast(`Bluetooth controller connected: <b>${pad.id}</b>`, 'phosphor', 4500);
    } else {
      hud.toast('Controller disconnected.');
    }
  };
  syncGamepadUi(input.gamepad.refreshActive()?.id ?? null);
  bindTouch(input, () => input.queueSonar());

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      input.clear();
      persist();
      if (mode === 'playing') pause();
    }
  });
  window.addEventListener('pagehide', persist);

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
    switch (e.type) {
      case 'feed': audio.feed(); break;
      case 'eat': audio.eat(); break;
      case 'drop':
        if (!tips.coinSeen) {
          tips.coinSeen = true;
          hud.toast('A fed fish dropped a coin. Swim close to collect it.');
        }
        break;
      case 'coin': {
        audio.coin(e.tier);
        if (e.tier >= 2) input.gamepad.rumble(110, 0.3, 0.15);
        const p = world.project(sim.sub.pos);
        if (p.visible && xr.mode !== 'gyro-stereo') hud.floater(`+${e.value}`, p.x, p.y, e.tier >= 3);
        world.burstAt(sim.sub.pos, 6);
        if (!tips.shopHinted && sim.coins >= sim.priceOf('clown')) {
          tips.shopHinted = true;
          hud.toast(touchMode ? 'You can afford a new fish. Tap <b>The dock</b>.' : 'You can afford a new fish. Open <b>the dock</b> with <b>B</b>.', '', 5000);
        }
        break;
      }
      case 'grow': {
        const last = growToastAt.get(e.species) ?? -99;
        if (time - last > 25) {
          growToastAt.set(e.species, time);
          hud.toast(`Your ${getSpecies(e.species).name.toLowerCase()} is growing. Bigger fish pay more.`);
        }
        break;
      }
      case 'sonar':
        audio.sonar();
        input.gamepad.rumble(180, 0.45, 0.2);
        break;
      case 'veilfin-appear':
        audio.veilfin();
        hud.toast(touchMode ? 'Something pale is circling the reef. Tap <b>Ping</b> to see it.' : 'Something pale is circling the reef. Ping sonar with <b>F</b> to see it.', 'phosphor', 6000);
        break;
      case 'veilfin-fed':
        input.gamepad.rumble(280, 0.7, 0.4);
        hud.toast(`The Veilfin took the food and left a pearl worth <b>${VEILFIN.reward}</b>.`, 'legend', 6000);
        break;
      case 'tier':
        audio.tierUp();
        hud.toast(`${TIERS[e.index].name} reached. New residents at the dock.`, 'legend', 5500);
        break;
      case 'purchase':
        audio.purchase(e.legendary);
        hud.toast(e.legendary ? 'The Slopfish has arrived. The reef will never be the same.' : `${e.what} ${e.upgrade ? 'upgraded' : 'joined the reef'}.`, e.legendary ? 'legend' : '');
        break;
      case 'hopper-empty':
        audio.empty();
        hud.flashEmptyHopper();
        break;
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

    if (mode === 'title' || mode === 'paused' || shop.isOpen || !padModal.hidden) {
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
      if (world.quality === 'high') hud.drawScope(sim, time);
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 1 / 15;
        if (world.quality === 'low') hud.drawScope(sim, time);
        hud.update(sim);
        shop.render(sim);
      }
      autosave -= dt;
      if (autosave <= 0) {
        autosave = SIM.autosaveInterval;
        persist();
      }
    }

    if (!fromXr) scheduleStandardLoop();
  };

  void rafId;
  void timerId;
  rafId = requestAnimationFrame((t) => stepLoop(t, false));
  refreshTitle();
  if (params.get('autostart') === '1') dive(true);

  // Test/debug hook: read-only views plus the same actions the UI performs.
  (window as unknown as { __fishslop: unknown }).__fishslop = {
    get sim() { return sim; },
    get mode() { return mode; },
    get shopOpen() { return shop.isOpen; },
    get quality() { return world.quality; },
    get render() { return world.stats; },
    get night() { return world.isNight; },
    get world() { return world; },
    get touchMode() { return touchMode; },
    get firstPerson() { return world.isFirstPerson; },
    get xrMode() { return xr.mode; },
    get gamepad() { return input.gamepad.connected; },
  };
}

try {
  boot();
} catch (err) {
  console.error('[fishslop] E_BOOT', err);
  const e = document.getElementById('webgl-error');
  if (e) {
    e.hidden = false;
    e.textContent = 'The reef failed to load. Reload the page to try again.';
  }
}
