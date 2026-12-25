/**
 * Procedural WebAudio soundscape for open-world underwater exploration.
 * Zero audio files shipped. Gently shifts its harmonic drone per biome.
 */

type Ctx = AudioContext;

export class Audio {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private readonly droneOscs: { osc: OscillatorNode; mult: number }[] = [];
  private currentDroneHz = 55;
  private muted = false;
  private moanTimer = 28;

  get ready(): boolean {
    return this.ctx !== null;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 4;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(comp).connect(ctx.destination);
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this.impulse(3.2, 2.4);
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      this.reverb.connect(wet).connect(this.master);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.9;
      this.sfx.connect(this.master);
      this.sfx.connect(this.reverb);
      this.ambience();
      this.engine();
    } catch (err) {
      console.error('[fishslop] E_AUDIO_INIT', (err as Error).name);
      this.ctx = null;
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.08);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  resume(): void {
    void this.ctx?.resume();
  }

  /** Smoothly cross-fades the underwater drone pitch to match the current biome. */
  setBiomeTone(hz: number): void {
    this.currentDroneHz = hz;
    const ctx = this.ctx;
    if (!ctx || !this.droneOscs.length) return;
    const t = ctx.currentTime;
    for (const d of this.droneOscs) {
      d.osc.frequency.setTargetAtTime(hz * d.mult, t, 2.2);
    }
  }

  private impulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  private noiseBuffer(seconds: number, brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  /** Deep-water bed: brown noise swell + a quiet harmonic drone tuned to the biome. */
  private ambience(): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(6, true);
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(lp.frequency);
    const g = ctx.createGain();
    g.gain.value = 0.32;
    src.connect(lp).connect(g).connect(this.master!);
    src.start();
    lfo.start();
    for (const [mult, v] of [[1, 0.036], [1.498, 0.024], [2.005, 0.012]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = this.currentDroneHz * mult;
      const og = ctx.createGain();
      og.gain.value = v;
      o.connect(og).connect(this.master!);
      o.connect(og).connect(this.reverb!);
      o.start();
      this.droneOscs.push({ osc: o, mult });
    }
  }

  private engine(): void {
    const ctx = this.ctx!;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 42;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 160;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.master!);
    this.engineOsc.start();
  }

  /** Called every frame with sub speed so the motor hum follows the throttle. */
  tick(dt: number, speed: number, boosting: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const t = ctx.currentTime;
    const s = Math.min(1, speed / 14);
    this.engineOsc.frequency.setTargetAtTime(38 + s * 38 + (boosting ? 18 : 0), t, 0.2);
    this.engineFilter.frequency.setTargetAtTime(140 + s * 420, t, 0.2);
    this.engineGain.gain.setTargetAtTime(0.02 + s * 0.085, t, 0.25);
    this.moanTimer -= dt;
    if (this.moanTimer <= 0) {
      this.moanTimer = 38 + Math.random() * 42;
      this.whale();
    }
  }

  private tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; glide?: number; delay?: number; attack?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opts.glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.glide), t + dur);
    const g = ctx.createGain();
    const peak = opts.gain ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + (opts.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private whale(): void {
    const ctx = this.ctx;
    if (!ctx || !this.reverb) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(180, t);
    o.frequency.linearRampToValueAtTime(240, t + 1.6);
    o.frequency.linearRampToValueAtTime(130, t + 4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.048, t + 1.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
    o.connect(g).connect(this.reverb);
    o.start(t);
    o.stop(t + 4.4);
  }

  /** Soft harmonic swell played when crossing into a new biome. */
  biomeChime(droneHz = this.currentDroneHz, firstVisit = false): void {
    const base = droneHz * 4;
    const ratios = firstVisit ? [1, 1.25, 1.5, 2] : [1, 1.5];
    ratios.forEach((m, i) => {
      this.tone(base * m, firstVisit ? 2.4 : 1.7, {
        gain: firstVisit ? 0.065 : 0.042,
        attack: 0.28,
        delay: i * 0.14,
      });
    });
  }

  click(): void {
    this.tone(1400, 0.05, { gain: 0.05, type: 'triangle' });
  }
}
