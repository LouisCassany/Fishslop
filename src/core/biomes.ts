/**
 * Eight dramatically distinct underwater biome archetypes for the seamless
 * open-world ocean. Each Voronoi region draws its lighting, fog, terrain shape,
 * flora, rock, crystal, landmark architecture, and wildlife from one blueprint.
 */

export type BiomeId =
  | 'coral-atoll'
  | 'biolum-abyss'
  | 'volcanic-caldera'
  | 'kelp-cathedral'
  | 'glacial-shelf'
  | 'amber-canyon'
  | 'crystal-grotto'
  | 'twilight-basin';

export type TerrainShape =
  | 'atoll'
  | 'trench'
  | 'caldera'
  | 'valley'
  | 'terraces'
  | 'canyon'
  | 'spires'
  | 'dunes';

export type LandmarkKind =
  | 'ruins'
  | 'monoliths'
  | 'chimneys'
  | 'kelp-nave'
  | 'ice-arches'
  | 'canyon-arch'
  | 'crystal-cathedral'
  | 'dome-sanctuary';

export type CoralKind = 'branch' | 'brain' | 'fan' | 'tube' | 'anemone' | 'plate';

export interface LightPalette {
  fog: string;
  deep: string;
  surface: string;
  hemiSky: string;
  hemiGround: string;
  sun: string;
  caustic: string;
  ray: string;
  snowBase: string;
  snowGlow: string;
  fogDensity: number;
  sunIntensity: number;
  hemiIntensity: number;
  causticStrength: number;
  rayOpacity: number;
  /** Fraction (0..1) of marine snow motes that glow softly. */
  snowGlowFrac: number;
}

export interface BiomeBlueprint {
  id: BiomeId;
  label: string;
  tagline: string;
  swatch: string;
  accent: string;
  shape: TerrainShape;
  landmark: LandmarkKind;
  noiseFreq: number;
  amp: number;
  baseHeight: number;
  detailAmp: number;
  featureDepth: number;
  featureWidth: number;
  terraceStep: number;
  rippleAmp: number;
  sunDir: readonly [number, number, number];
  /** 0 = bright water (soft headlamp), 1.4 = pitch dark (strong headlamp). */
  headlightScale: number;
  day: LightPalette;
  night: LightPalette;
  terrain: {
    sand: string;
    darkSand: string;
    rock: string;
    accent: string;
  };
  rock: {
    base: string;
    top: string;
    moss: string;
    under: string;
    roughness: number;
  };
  stone: {
    base: string;
    weather: string;
    algae: string;
    roughness: number;
  };
  crystal: {
    color: string;
    emissive: string;
    lightColor: string;
    hueSpan: readonly [number, number];
  };
  flora: {
    corals: readonly string[];
    preferredCorals: readonly CoralKind[];
    kelpColor: string;
    kelpTint: string;
    kelpEmissive: string;
    grassColor: string;
    grassTint: string;
    nightGlow: number;
    /** Multipliers per 80×80 m chunk. */
    rocksPerChunk: number;
    coralsPerChunk: number;
    kelpPerChunk: number;
    kelpHeight: readonly [number, number];
    seagrassPerChunk: number;
    crystalsPerChunk: number;
    spiresPerChunk: number;
    ventsPerChunk: number;
  };
  jellies: readonly string[];
  speciesIds: readonly string[];
  /** Drone root frequency (Hz) for subtle soundscape color shifts between biomes. */
  droneHz: number;
}

export const BIOME_BLUEPRINTS: readonly BiomeBlueprint[] = [
  {
    id: 'coral-atoll',
    label: 'Coral Atoll',
    tagline: 'Sunlit turquoise lagoon, coral gardens, and sunken marble ruins.',
    swatch: '#0c5c70',
    accent: '#49f2df',
    shape: 'atoll',
    landmark: 'ruins',
    noiseFreq: 0.017,
    amp: 2.8,
    baseHeight: 3.2,
    detailAmp: 0.7,
    featureDepth: 4.5,
    featureWidth: 20,
    terraceStep: 0,
    rippleAmp: 0.14,
    sunDir: [0.3, 1.0, 0.2],
    headlightScale: 0.35,
    day: {
      fog: '#0c5063', deep: '#02141d', surface: '#86f0f5',
      hemiSky: '#98ecf4', hemiGround: '#163842', sun: '#e3fdff',
      caustic: '#c9faff', ray: '#a5f6ff', snowBase: '#ccebe8', snowGlow: '#48fff0',
      fogDensity: 0.0165, sunIntensity: 2.75, hemiIntensity: 1.35,
      causticStrength: 1.15, rayOpacity: 0.095, snowGlowFrac: 0.14,
    },
    night: {
      fog: '#031320', deep: '#01060b', surface: '#1e5078',
      hemiSky: '#2e5887', hemiGround: '#050c14', sun: '#9cc4ff',
      caustic: '#4ab8ff', ray: '#5aa6e8', snowBase: '#7ea2bd', snowGlow: '#3fffe0',
      fogDensity: 0.022, sunIntensity: 0.5, hemiIntensity: 0.58,
      causticStrength: 0.3, rayOpacity: 0.03, snowGlowFrac: 0.26,
    },
    terrain: { sand: '#e3d2a8', darkSand: '#a38e66', rock: '#4f635e', accent: '#6b854e' },
    rock: { base: '#5d6b66', top: '#c67a8e', moss: '#56703f', under: '#26302e', roughness: 0.94 },
    stone: { base: '#d2c6aa', weather: '#8f8b75', algae: '#5c7a4a', roughness: 0.88 },
    crystal: { color: '#7ff6ff', emissive: '#39d7ff', lightColor: '#5fe8ff', hueSpan: [0.47, 0.56] },
    flora: {
      corals: ['#ff5a7a', '#ff8a3d', '#ffc94a', '#b86bff', '#ff4fb8', '#4ad6c6', '#f25f3a', '#7ae05a'],
      preferredCorals: ['branch', 'brain', 'fan', 'plate', 'anemone', 'tube'],
      kelpColor: '#869a3c', kelpTint: '#c9a64a', kelpEmissive: '#172608',
      grassColor: '#6d9b3c', grassTint: '#d6c46a', nightGlow: 0.45,
      rocksPerChunk: 6, coralsPerChunk: 14, kelpPerChunk: 6, kelpHeight: [10, 20],
      seagrassPerChunk: 48, crystalsPerChunk: 1, spiresPerChunk: 0, ventsPerChunk: 0.2,
    },
    jellies: ['#ff8fe0', '#8fd9ff', '#c7a2ff', '#ffc27a'],
    speciesIds: ['atoll-tetra', 'atoll-clown', 'atoll-tang', 'atoll-angel'],
    droneHz: 55.0,
  },
  {
    id: 'biolum-abyss',
    label: 'Bioluminescent Abyss',
    tagline: 'Midnight indigo trenches lit by glowing monoliths and ghostly drifters.',
    swatch: '#0b163c',
    accent: '#42f6ff',
    shape: 'trench',
    landmark: 'monoliths',
    noiseFreq: 0.016,
    amp: 4.5,
    baseHeight: 4.8,
    detailAmp: 1.0,
    featureDepth: 7.5,
    featureWidth: 22,
    terraceStep: 0,
    rippleAmp: 0.08,
    sunDir: [-0.2, 0.9, -0.3],
    headlightScale: 1.35,
    day: {
      fog: '#06112b', deep: '#01030b', surface: '#2b58b0',
      hemiSky: '#244b8f', hemiGround: '#050817', sun: '#73b0ff',
      caustic: '#3ae8ff', ray: '#3d99ff', snowBase: '#5d9eff', snowGlow: '#48fff4',
      fogDensity: 0.021, sunIntensity: 0.9, hemiIntensity: 0.65,
      causticStrength: 0.35, rayOpacity: 0.045, snowGlowFrac: 0.52,
    },
    night: {
      fog: '#020614', deep: '#000105', surface: '#12295e',
      hemiSky: '#19356e', hemiGround: '#02030a', sun: '#5982ff',
      caustic: '#24e6ff', ray: '#2d75ff', snowBase: '#4074cc', snowGlow: '#7b6bff',
      fogDensity: 0.024, sunIntensity: 0.35, hemiIntensity: 0.42,
      causticStrength: 0.25, rayOpacity: 0.025, snowGlowFrac: 0.68,
    },
    terrain: { sand: '#1c2647', darkSand: '#0d1329', rock: '#182442', accent: '#1e6e8f' },
    rock: { base: '#1a233d', top: '#2ca9bd', moss: '#344199', under: '#090d1a', roughness: 0.85 },
    stone: { base: '#212e4f', weather: '#131d36', algae: '#22a3bd', roughness: 0.72 },
    crystal: { color: '#58ffff', emissive: '#1cc8ff', lightColor: '#3ef2ff', hueSpan: [0.49, 0.62] },
    flora: {
      corals: ['#2df7ff', '#6a7bff', '#ff54df', '#32ffbe', '#9f6eff'],
      preferredCorals: ['tube', 'anemone', 'fan', 'branch'],
      kelpColor: '#1a5f78', kelpTint: '#3ff7ff', kelpEmissive: '#094359',
      grassColor: '#1e5078', grassTint: '#59eaff', nightGlow: 1.45,
      rocksPerChunk: 5, coralsPerChunk: 10, kelpPerChunk: 3, kelpHeight: [9, 18],
      seagrassPerChunk: 22, crystalsPerChunk: 3, spiresPerChunk: 2, ventsPerChunk: 0.4,
    },
    jellies: ['#3ef8ff', '#a87dff', '#ff59de', '#5effb8'],
    speciesIds: ['abyss-spark', 'abyss-spot', 'abyss-leviathan'],
    droneHz: 41.2,
  },
  {
    id: 'volcanic-caldera',
    label: 'Volcanic Caldera',
    tagline: 'Smoky crimson depths ringed by basalt chimneys and ember plumes.',
    swatch: '#4a1712',
    accent: '#ff7d30',
    shape: 'caldera',
    landmark: 'chimneys',
    noiseFreq: 0.019,
    amp: 4.8,
    baseHeight: 4.2,
    detailAmp: 1.15,
    featureDepth: 6.5,
    featureWidth: 26,
    terraceStep: 0,
    rippleAmp: 0.04,
    sunDir: [0.4, 0.75, -0.35],
    headlightScale: 1.1,
    day: {
      fog: '#3d1510', deep: '#120404', surface: '#e06b34',
      hemiSky: '#b55635', hemiGround: '#1a0b09', sun: '#ffb47d',
      caustic: '#ff8a38', ray: '#ff7a3b', snowBase: '#ffb082', snowGlow: '#ff6c2b',
      fogDensity: 0.0195, sunIntensity: 1.7, hemiIntensity: 0.88,
      causticStrength: 0.55, rayOpacity: 0.055, snowGlowFrac: 0.44,
    },
    night: {
      fog: '#1c0806', deep: '#090202', surface: '#752916',
      hemiSky: '#5c2317', hemiGround: '#0d0403', sun: '#ff7840',
      caustic: '#ff6624', ray: '#ff5224', snowBase: '#8c3d28', snowGlow: '#ff962e',
      fogDensity: 0.023, sunIntensity: 0.55, hemiIntensity: 0.52,
      causticStrength: 0.35, rayOpacity: 0.03, snowGlowFrac: 0.55,
    },
    terrain: { sand: '#3b2420', darkSand: '#1a1110', rock: '#292222', accent: '#993818' },
    rock: { base: '#2b2221', top: '#783426', moss: '#4a291b', under: '#0f0b0b', roughness: 0.96 },
    stone: { base: '#332928', weather: '#1c1515', algae: '#a84019', roughness: 0.92 },
    crystal: { color: '#ff8b3d', emissive: '#ff4912', lightColor: '#ff7a2b', hueSpan: [0.02, 0.09] },
    flora: {
      corals: ['#ff6e2b', '#ff3b3b', '#ffab36', '#c93822', '#ffe073'],
      preferredCorals: ['tube', 'brain', 'plate', 'anemone'],
      kelpColor: '#4f2820', kelpTint: '#ff7e38', kelpEmissive: '#381207',
      grassColor: '#4a281d', grassTint: '#b84b1e', nightGlow: 1.05,
      rocksPerChunk: 7, coralsPerChunk: 9, kelpPerChunk: 0, kelpHeight: [8, 12],
      seagrassPerChunk: 14, crystalsPerChunk: 2.5, spiresPerChunk: 2.2, ventsPerChunk: 1.4,
    },
    jellies: ['#ff7a3b', '#ffbe4a', '#ff4057', '#ff9e66'],
    speciesIds: ['caldera-ember', 'caldera-magma', 'caldera-drifter'],
    droneHz: 46.25,
  },
  {
    id: 'kelp-cathedral',
    label: 'Kelp Cathedral',
    tagline: 'Emerald light shafts piercing soaring aisles of swaying giant kelp.',
    swatch: '#104938',
    accent: '#8cf06a',
    shape: 'valley',
    landmark: 'kelp-nave',
    noiseFreq: 0.015,
    amp: 3.2,
    baseHeight: 3.4,
    detailAmp: 0.75,
    featureDepth: 4.8,
    featureWidth: 26,
    terraceStep: 0,
    rippleAmp: 0.12,
    sunDir: [0.18, 1.0, 0.25],
    headlightScale: 0.65,
    day: {
      fog: '#0f4739', deep: '#031712', surface: '#8ff2bf',
      hemiSky: '#8fe6bc', hemiGround: '#102b22', sun: '#e3ffe8',
      caustic: '#b0ffd1', ray: '#a3ffba', snowBase: '#b8e8c8', snowGlow: '#82ff8f',
      fogDensity: 0.017, sunIntensity: 2.35, hemiIntensity: 1.2,
      causticStrength: 0.95, rayOpacity: 0.12, snowGlowFrac: 0.2,
    },
    night: {
      fog: '#041a15', deep: '#010a08', surface: '#1e5c45',
      hemiSky: '#24634b', hemiGround: '#05120e', sun: '#8ce3b8',
      caustic: '#52f0a8', ray: '#4cd695', snowBase: '#699982', snowGlow: '#9eff6b',
      fogDensity: 0.022, sunIntensity: 0.45, hemiIntensity: 0.55,
      causticStrength: 0.35, rayOpacity: 0.035, snowGlowFrac: 0.36,
    },
    terrain: { sand: '#9ca87f', darkSand: '#4c5c43', rock: '#334d42', accent: '#4b7a38' },
    rock: { base: '#3d5247', top: '#789e52', moss: '#3f6e33', under: '#17241d', roughness: 0.95 },
    stone: { base: '#7d8c74', weather: '#4f5e4b', algae: '#4b8a42', roughness: 0.9 },
    crystal: { color: '#94ffbd', emissive: '#38e887', lightColor: '#6effad', hueSpan: [0.35, 0.44] },
    flora: {
      corals: ['#8df06e', '#d6e85a', '#4ad69c', '#ffb84a', '#59b86b'],
      preferredCorals: ['fan', 'branch', 'anemone', 'tube'],
      kelpColor: '#5f9e36', kelpTint: '#d6c34a', kelpEmissive: '#102908',
      grassColor: '#488c34', grassTint: '#b8d955', nightGlow: 0.5,
      rocksPerChunk: 5, coralsPerChunk: 10, kelpPerChunk: 22, kelpHeight: [16, 30],
      seagrassPerChunk: 62, crystalsPerChunk: 0.8, spiresPerChunk: 0, ventsPerChunk: 0.25,
    },
    jellies: ['#9eff9e', '#ffe073', '#6effd6', '#b8ff6b'],
    speciesIds: ['kelp-jade', 'kelp-garibaldi', 'kelp-sage'],
    droneHz: 61.74,
  },
  {
    id: 'glacial-shelf',
    label: 'Glacial Ice Shelf',
    tagline: 'Arctic cerulean terraces beneath soaring crystalline ice arches.',
    swatch: '#184b6e',
    accent: '#b8f2ff',
    shape: 'terraces',
    landmark: 'ice-arches',
    noiseFreq: 0.015,
    amp: 4.0,
    baseHeight: 3.8,
    detailAmp: 0.65,
    featureDepth: 4.5,
    featureWidth: 24,
    terraceStep: 2.2,
    rippleAmp: 0.05,
    sunDir: [0.25, 0.95, -0.2],
    headlightScale: 0.4,
    day: {
      fog: '#265c85', deep: '#071b30', surface: '#daf6ff',
      hemiSky: '#c7ecff', hemiGround: '#1b3d59', sun: '#f5fbff',
      caustic: '#e0f8ff', ray: '#ccf2ff', snowBase: '#edf8ff', snowGlow: '#8fefff',
      fogDensity: 0.015, sunIntensity: 2.9, hemiIntensity: 1.45,
      causticStrength: 1.1, rayOpacity: 0.1, snowGlowFrac: 0.24,
    },
    night: {
      fog: '#0a1f36', deep: '#030b14', surface: '#366891',
      hemiSky: '#3b6f99', hemiGround: '#081421', sun: '#bfe0ff',
      caustic: '#75d8ff', ray: '#75cfff', snowBase: '#9bc4e0', snowGlow: '#6effd4',
      fogDensity: 0.02, sunIntensity: 0.6, hemiIntensity: 0.68,
      causticStrength: 0.35, rayOpacity: 0.04, snowGlowFrac: 0.4,
    },
    terrain: { sand: '#cfe8f5', darkSand: '#6893b0', rock: '#3d698c', accent: '#99d4f2' },
    rock: { base: '#5f87a6', top: '#d9f2ff', moss: '#82bad9', under: '#203c52', roughness: 0.48 },
    stone: { base: '#bfe6fa', weather: '#77aacc', algae: '#599ec2', roughness: 0.32 },
    crystal: { color: '#cff5ff', emissive: '#54d4ff', lightColor: '#9cebff', hueSpan: [0.52, 0.58] },
    flora: {
      corals: ['#8ce8ff', '#59bfff', '#d1f7ff', '#8f9bff', '#6ef5e3'],
      preferredCorals: ['plate', 'tube', 'anemone', 'fan'],
      kelpColor: '#487fa3', kelpTint: '#9ce8ff', kelpEmissive: '#0c2638',
      grassColor: '#5694b5', grassTint: '#b8e8ff', nightGlow: 0.55,
      rocksPerChunk: 5, coralsPerChunk: 6, kelpPerChunk: 0, kelpHeight: [8, 12],
      seagrassPerChunk: 14, crystalsPerChunk: 2.2, spiresPerChunk: 2.0, ventsPerChunk: 0.3,
    },
    jellies: ['#b8f2ff', '#d4c4ff', '#75e8ff', '#82ffd9'],
    speciesIds: ['ice-silver', 'ice-royal', 'ice-whale'],
    droneHz: 65.41,
  },
  {
    id: 'amber-canyon',
    label: 'Amber Canyon',
    tagline: 'Warm copper waters winding through terraced sandstone arches.',
    swatch: '#5e3c1b',
    accent: '#ffc459',
    shape: 'canyon',
    landmark: 'canyon-arch',
    noiseFreq: 0.017,
    amp: 3.4,
    baseHeight: 3.6,
    detailAmp: 0.85,
    featureDepth: 6.2,
    featureWidth: 24,
    terraceStep: 1.7,
    rippleAmp: 0.16,
    sunDir: [0.55, 0.8, 0.2],
    headlightScale: 0.5,
    day: {
      fog: '#543e1f', deep: '#171005', surface: '#ffe1a3',
      hemiSky: '#f0cc8e', hemiGround: '#2b1e0e', sun: '#fff1cc',
      caustic: '#ffdf9c', ray: '#ffd98f', snowBase: '#fae6be', snowGlow: '#ffcf59',
      fogDensity: 0.016, sunIntensity: 2.65, hemiIntensity: 1.25,
      causticStrength: 1.1, rayOpacity: 0.11, snowGlowFrac: 0.18,
    },
    night: {
      fog: '#1f1509', deep: '#080502', surface: '#6b4d26',
      hemiSky: '#593e1e', hemiGround: '#0d0904', sun: '#ffca80',
      caustic: '#ffb84d', ray: '#ffbb5c', snowBase: '#a88a5b', snowGlow: '#ffbd40',
      fogDensity: 0.022, sunIntensity: 0.5, hemiIntensity: 0.55,
      causticStrength: 0.35, rayOpacity: 0.03, snowGlowFrac: 0.32,
    },
    terrain: { sand: '#d9b57c', darkSand: '#8c6538', rock: '#694629', accent: '#b87235' },
    rock: { base: '#7d5733', top: '#d99e57', moss: '#8f7236', under: '#33200f', roughness: 0.94 },
    stone: { base: '#c99359', weather: '#8a5d32', algae: '#756633', roughness: 0.9 },
    crystal: { color: '#ffdd82', emissive: '#ffa62b', lightColor: '#ffca59', hueSpan: [0.09, 0.14] },
    flora: {
      corals: ['#ff9c42', '#ffd159', '#e8683a', '#bf7a32', '#ffe69e', '#e35656'],
      preferredCorals: ['plate', 'brain', 'branch', 'tube', 'fan'],
      kelpColor: '#9e7f34', kelpTint: '#e3bf54', kelpEmissive: '#261a06',
      grassColor: '#8c7e30', grassTint: '#e3c866', nightGlow: 0.45,
      rocksPerChunk: 6, coralsPerChunk: 11, kelpPerChunk: 4, kelpHeight: [10, 18],
      seagrassPerChunk: 34, crystalsPerChunk: 1.0, spiresPerChunk: 1.2, ventsPerChunk: 0.25,
    },
    jellies: ['#ffd273', '#ff9b66', '#ffe8a8', '#ff7a8a'],
    speciesIds: ['canyon-copper', 'canyon-puffer', 'canyon-gold'],
    droneHz: 58.27,
  },
  {
    id: 'crystal-grotto',
    label: 'Crystal Grotto',
    tagline: 'Violet caverns sparkling with towering amethyst prisms.',
    swatch: '#2d1659',
    accent: '#d18cff',
    shape: 'spires',
    landmark: 'crystal-cathedral',
    noiseFreq: 0.018,
    amp: 3.6,
    baseHeight: 3.8,
    detailAmp: 0.95,
    featureDepth: 6.0,
    featureWidth: 20,
    terraceStep: 0,
    rippleAmp: 0.06,
    sunDir: [-0.25, 0.9, 0.3],
    headlightScale: 0.85,
    day: {
      fog: '#29174d', deep: '#0b0517', surface: '#c29eff',
      hemiSky: '#a27ae6', hemiGround: '#160b29', sun: '#f0dbff',
      caustic: '#df9cff', ray: '#cc9eff', snowBase: '#dec7ff', snowGlow: '#ff70e5',
      fogDensity: 0.018, sunIntensity: 2.0, hemiIntensity: 1.05,
      causticStrength: 0.85, rayOpacity: 0.08, snowGlowFrac: 0.42,
    },
    night: {
      fog: '#140a29', deep: '#04020a', surface: '#5c389c',
      hemiSky: '#4e2f87', hemiGround: '#090414', sun: '#cc9eff',
      caustic: '#bd6eff', ray: '#a86eff', snowBase: '#8f72b8', snowGlow: '#ff52e2',
      fogDensity: 0.022, sunIntensity: 0.55, hemiIntensity: 0.58,
      causticStrength: 0.45, rayOpacity: 0.04, snowGlowFrac: 0.55,
    },
    terrain: { sand: '#5c4b7a', darkSand: '#2a1f3d', rock: '#382a54', accent: '#7c45a8' },
    rock: { base: '#3d2e5c', top: '#a86ee6', moss: '#5c4a8c', under: '#160e26', roughness: 0.62 },
    stone: { base: '#6e5299', weather: '#3f2e5c', algae: '#a859e0', roughness: 0.4 },
    crystal: { color: '#f0b8ff', emissive: '#b54dff', lightColor: '#d982ff', hueSpan: [0.76, 0.88] },
    flora: {
      corals: ['#cf7dff', '#ff70e0', '#7dc7ff', '#a382ff', '#ff9eed'],
      preferredCorals: ['anemone', 'tube', 'branch', 'plate'],
      kelpColor: '#593b8c', kelpTint: '#cf82ff', kelpEmissive: '#220f40',
      grassColor: '#593d8c', grassTint: '#b88cff', nightGlow: 1.2,
      rocksPerChunk: 5, coralsPerChunk: 10, kelpPerChunk: 2, kelpHeight: [9, 16],
      seagrassPerChunk: 24, crystalsPerChunk: 4.5, spiresPerChunk: 3.2, ventsPerChunk: 0.35,
    },
    jellies: ['#e09eff', '#ff75e0', '#8cd4ff', '#bfa3ff'],
    speciesIds: ['crystal-prism', 'crystal-mandarin', 'crystal-seraph'],
    droneHz: 49.0,
  },
  {
    id: 'twilight-basin',
    label: 'Twilight Basin',
    tagline: 'Pastel dusk waters across sweeping dunes and opalescent giants.',
    swatch: '#422c4a',
    accent: '#ffa8d8',
    shape: 'dunes',
    landmark: 'dome-sanctuary',
    noiseFreq: 0.014,
    amp: 2.6,
    baseHeight: 3.4,
    detailAmp: 0.6,
    featureDepth: 3.5,
    featureWidth: 28,
    terraceStep: 0,
    rippleAmp: 0.2,
    sunDir: [0.65, 0.55, -0.35],
    headlightScale: 0.6,
    day: {
      fog: '#3d304f', deep: '#110b1c', surface: '#ffb8da',
      hemiSky: '#c7a3d9', hemiGround: '#1d1629', sun: '#ffe3f0',
      caustic: '#ffc7e6', ray: '#ffd4ec', snowBase: '#f5d9eb', snowGlow: '#ff94cf',
      fogDensity: 0.016, sunIntensity: 2.25, hemiIntensity: 1.2,
      causticStrength: 0.9, rayOpacity: 0.1, snowGlowFrac: 0.26,
    },
    night: {
      fog: '#191126', deep: '#06040d', surface: '#704269',
      hemiSky: '#5c3c6b', hemiGround: '#0a0712', sun: '#d9a3e6',
      caustic: '#ff8cc7', ray: '#cf8cd9', snowBase: '#9e7da8', snowGlow: '#ffa3d4',
      fogDensity: 0.022, sunIntensity: 0.5, hemiIntensity: 0.58,
      causticStrength: 0.35, rayOpacity: 0.035, snowGlowFrac: 0.42,
    },
    terrain: { sand: '#c4a8b8', darkSand: '#6b536b', rock: '#4f3d59', accent: '#8c698f' },
    rock: { base: '#594766', top: '#e0a8c7', moss: '#8c7aa3', under: '#211829', roughness: 0.85 },
    stone: { base: '#e0d1e0', weather: '#998299', algae: '#827aa3', roughness: 0.65 },
    crystal: { color: '#ffd6ee', emissive: '#ff85c7', lightColor: '#ffb0de', hueSpan: [0.85, 0.96] },
    flora: {
      corals: ['#ffa3d4', '#c9a3ff', '#ffd6a3', '#a3e8ff', '#ff8ab8'],
      preferredCorals: ['fan', 'anemone', 'plate', 'brain'],
      kelpColor: '#6b4d78', kelpTint: '#e6a8d4', kelpEmissive: '#1e1026',
      grassColor: '#755987', grassTint: '#e8b0d8', nightGlow: 0.7,
      rocksPerChunk: 4, coralsPerChunk: 9, kelpPerChunk: 5, kelpHeight: [12, 22],
      seagrassPerChunk: 42, crystalsPerChunk: 1.5, spiresPerChunk: 0.6, ventsPerChunk: 0.3,
    },
    jellies: ['#ffb0de', '#d4b8ff', '#ffe0b8', '#b8e8ff'],
    speciesIds: ['twilight-pearl', 'twilight-sail', 'twilight-manta'],
    droneHz: 51.91,
  },
] as const;

const BY_ID = new Map(BIOME_BLUEPRINTS.map((b) => [b.id, b]));

export function getBiome(id: BiomeId): BiomeBlueprint {
  return BY_ID.get(id) ?? BIOME_BLUEPRINTS[0];
}
