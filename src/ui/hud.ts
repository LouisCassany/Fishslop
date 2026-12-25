import { BIOME_BLUEPRINTS } from '../core/biomes';
import { WORLD } from '../core/config';
import { bearingToCardinal } from '../core/openWorld';
import type { Sim } from '../core/sim';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`E_DOM_MISSING: #${id}`);
  return el as T;
};

/** Serene exploration HUD: current biome, discovery count, nearest biome hint, telemetry & toasts. */
export class Hud {
  readonly root = $('hud');
  private readonly biomeName = $('biome-name');
  private readonly biomeTagline = $('biome-tagline');
  private readonly biomeSwatch = $('biome-swatch');
  private readonly discovered = $('discovered');
  private readonly wildlife = $('wildlife');
  private readonly nearestBiome = $('nearest-biome');
  private readonly depth = $('depth');
  private readonly heading = $('heading');
  private readonly speed = $('speed');
  private readonly toasts = $('toasts');
  private lastText = new Map<HTMLElement, string>();
  private lastAccent = '';

  private text(el: HTMLElement | null, value: string): void {
    if (!el || this.lastText.get(el) === value) return;
    this.lastText.set(el, value);
    el.textContent = value;
  }

  update(sim: Sim): void {
    const bp = sim.currentBiome;
    this.text(this.biomeName, bp.label);
    this.text(this.biomeTagline, bp.tagline);
    if (this.lastAccent !== bp.accent) {
      this.lastAccent = bp.accent;
      this.biomeSwatch.style.background = bp.accent;
      this.biomeSwatch.style.boxShadow = `0 0 12px ${bp.accent}`;
    }

    this.text(this.discovered, `${sim.discoveredBiomes.size}/${BIOME_BLUEPRINTS.length} biomes`);
    this.text(this.wildlife, `${sim.speciesHereCount} species`);

    const nearby = sim.getNearbyBiomes(8);
    const next = nearby.find((b) => b.biome.id !== bp.id);
    if (next) {
      const dist = Math.round(next.dist);
      const shortName = next.biome.label.replace(/^Bioluminescent /, '').replace(/^Glacial /, '').replace(/ Shelf$/, '');
      this.text(this.nearestBiome, `${next.cardinal} · ${shortName} · ${dist} m`);
    } else {
      this.text(this.nearestBiome, 'Open sea');
    }

    this.text(this.depth, `${Math.max(0, Math.round(WORLD.surfaceY - sim.sub.pos.y))} m`);
    const deg = ((-sim.sub.heading * 180) / Math.PI + 360) % 360;
    this.text(this.heading, `${String(Math.round(deg) % 360).padStart(3, '0')}° ${bearingToCardinal(deg)}`);
    const knots = (sim.sub.vel.length() * 1.94384).toFixed(1);
    this.text(this.speed, `${knots} kt`);
  }

  toast(html: string, kind: '' | 'accent' = '', ms = 3600): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = html;
    this.toasts.prepend(el);
    while (this.toasts.children.length > 3) this.toasts.lastElementChild?.remove();
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 450);
    }, ms);
  }
}
