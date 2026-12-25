/**
 * Pure creature data for the open-world ocean explorer.
 * Every biome draws its wildlife from this unified catalogue so crossing
 * biome borders swaps schools seamlessly with zero shader recompiles.
 */

export type Pattern = 'neon' | 'bands' | 'gradient' | 'spots' | 'stripes' | 'iridescent' | 'ghost';

export interface BodyShape {
  /** Nose-to-tail length in metres at scale 1. */
  length: number;
  /** Max body height as a fraction of length. */
  height: number;
  /** Max body width as a fraction of length. */
  width: number;
  /** 0..1 position of the thickest point along the body. */
  peak: number;
  tailSize: number;
  dorsal: number;
  /** Tall fin sails (angelfish / gliders), fraction of length. */
  sail: number;
  pectoral: number;
}

export interface Species {
  id: string;
  name: string;
  shape: BodyShape;
  palette: { body: string; belly: string; accent: string };
  pattern: Pattern;
  patternScale: number;
  glow: number;
  speed: number;
  schooling: boolean;
  /** True for large slow-orbiting showcase creatures. */
  giant?: boolean;
  /** Preferred clearance band above the sea floor (metres). */
  altitude: [number, number];
  swimFrequency: number;
  /** Relative spawn weight within its biome. */
  weight: number;
}

export const SPECIES: readonly Species[] = [
  // --- Coral Atoll ---
  {
    id: 'atoll-tetra',
    name: 'Lagoon glimmer',
    shape: { length: 0.78, height: 0.28, width: 0.13, peak: 0.36, tailSize: 0.34, dorsal: 0.14, sail: 0, pectoral: 0.1 },
    palette: { body: '#5c93b8', belly: '#e2f1f8', accent: '#3ff2ff' },
    pattern: 'neon',
    patternScale: 1,
    glow: 0.75,
    speed: 3.6,
    schooling: true,
    altitude: [3, 14],
    swimFrequency: 15,
    weight: 3.2,
  },
  {
    id: 'atoll-clown',
    name: 'Coral clownfish',
    shape: { length: 1.05, height: 0.38, width: 0.19, peak: 0.4, tailSize: 0.3, dorsal: 0.2, sail: 0, pectoral: 0.14 },
    palette: { body: '#ff6a1f', belly: '#ffa559', accent: '#fff7eb' },
    pattern: 'bands',
    patternScale: 3,
    glow: 0.05,
    speed: 2.5,
    schooling: false,
    altitude: [2, 9],
    swimFrequency: 11,
    weight: 1.6,
  },
  {
    id: 'atoll-tang',
    name: 'Sunburst tang',
    shape: { length: 1.35, height: 0.62, width: 0.14, peak: 0.42, tailSize: 0.32, dorsal: 0.3, sail: 0, pectoral: 0.13 },
    palette: { body: '#ffd21f', belly: '#fff082', accent: '#fff9d6' },
    pattern: 'gradient',
    patternScale: 1,
    glow: 0,
    speed: 3.1,
    schooling: true,
    altitude: [4, 16],
    swimFrequency: 9,
    weight: 2.0,
  },
  {
    id: 'atoll-angel',
    name: 'Reef crown angel',
    shape: { length: 1.6, height: 0.72, width: 0.12, peak: 0.38, tailSize: 0.32, dorsal: 0.12, sail: 0.56, pectoral: 0.15 },
    palette: { body: '#24489e', belly: '#f7c948', accent: '#ffe16b' },
    pattern: 'stripes',
    patternScale: 2.3,
    glow: 0.1,
    speed: 2.2,
    schooling: false,
    altitude: [5, 18],
    swimFrequency: 6.5,
    weight: 1.1,
  },

  // --- Bioluminescent Abyss ---
  {
    id: 'abyss-spark',
    name: 'Abyss lanternlet',
    shape: { length: 0.85, height: 0.24, width: 0.14, peak: 0.32, tailSize: 0.42, dorsal: 0.18, sail: 0, pectoral: 0.12 },
    palette: { body: '#12224d', belly: '#1f4f91', accent: '#3ff8ff' },
    pattern: 'neon',
    patternScale: 1,
    glow: 1.6,
    speed: 3.2,
    schooling: true,
    altitude: [4, 20],
    swimFrequency: 13,
    weight: 3.0,
  },
  {
    id: 'abyss-spot',
    name: 'Starfield dart',
    shape: { length: 1.25, height: 0.32, width: 0.16, peak: 0.36, tailSize: 0.38, dorsal: 0.22, sail: 0.14, pectoral: 0.18 },
    palette: { body: '#17193f', belly: '#3a4999', accent: '#ff52e5' },
    pattern: 'spots',
    patternScale: 9,
    glow: 1.35,
    speed: 2.7,
    schooling: false,
    altitude: [4, 18],
    swimFrequency: 9,
    weight: 1.6,
  },
  {
    id: 'abyss-leviathan',
    name: 'Azure veilfin',
    shape: { length: 5.2, height: 0.28, width: 0.14, peak: 0.3, tailSize: 0.62, dorsal: 0.44, sail: 0.28, pectoral: 0.32 },
    palette: { body: '#7ff4ff', belly: '#e3fdff', accent: '#8e6bff' },
    pattern: 'ghost',
    patternScale: 1,
    glow: 1.5,
    speed: 3.8,
    schooling: false,
    giant: true,
    altitude: [10, 24],
    swimFrequency: 4.2,
    weight: 0.35,
  },

  // --- Volcanic Caldera ---
  {
    id: 'caldera-ember',
    name: 'Cinder minnow',
    shape: { length: 0.88, height: 0.26, width: 0.15, peak: 0.38, tailSize: 0.36, dorsal: 0.16, sail: 0, pectoral: 0.1 },
    palette: { body: '#2f1916', belly: '#75291a', accent: '#ff7b24' },
    pattern: 'neon',
    patternScale: 1,
    glow: 1.45,
    speed: 4.0,
    schooling: true,
    altitude: [3, 15],
    swimFrequency: 16,
    weight: 3.2,
  },
  {
    id: 'caldera-magma',
    name: 'Magma dragonet',
    shape: { length: 1.45, height: 0.38, width: 0.24, peak: 0.34, tailSize: 0.36, dorsal: 0.32, sail: 0.12, pectoral: 0.22 },
    palette: { body: '#1f1210', belly: '#c43e16', accent: '#ffcb47' },
    pattern: 'spots',
    patternScale: 10,
    glow: 1.1,
    speed: 2.8,
    schooling: false,
    altitude: [2, 13],
    swimFrequency: 10,
    weight: 1.8,
  },
  {
    id: 'caldera-drifter',
    name: 'Obsidian phoenix',
    shape: { length: 4.6, height: 0.32, width: 0.16, peak: 0.32, tailSize: 0.56, dorsal: 0.38, sail: 0.26, pectoral: 0.28 },
    palette: { body: '#ff6c2b', belly: '#ffda78', accent: '#ff2f55' },
    pattern: 'iridescent',
    patternScale: 1,
    glow: 1.25,
    speed: 3.2,
    schooling: false,
    giant: true,
    altitude: [9, 22],
    swimFrequency: 4.6,
    weight: 0.38,
  },

  // --- Emerald Kelp Cathedral ---
  {
    id: 'kelp-jade',
    name: 'Canopy darter',
    shape: { length: 0.9, height: 0.24, width: 0.12, peak: 0.36, tailSize: 0.36, dorsal: 0.14, sail: 0, pectoral: 0.12 },
    palette: { body: '#2c6b4d', belly: '#a4e3b8', accent: '#e7f56c' },
    pattern: 'gradient',
    patternScale: 1,
    glow: 0.25,
    speed: 3.8,
    schooling: true,
    altitude: [4, 20],
    swimFrequency: 14,
    weight: 3.0,
  },
  {
    id: 'kelp-garibaldi',
    name: 'Kelp tiger',
    shape: { length: 1.35, height: 0.52, width: 0.16, peak: 0.4, tailSize: 0.32, dorsal: 0.26, sail: 0.12, pectoral: 0.15 },
    palette: { body: '#d96926', belly: '#ffc166', accent: '#1a2e22' },
    pattern: 'stripes',
    patternScale: 2.2,
    glow: 0,
    speed: 2.6,
    schooling: false,
    altitude: [4, 17],
    swimFrequency: 8.5,
    weight: 1.7,
  },
  {
    id: 'kelp-sage',
    name: 'Verdant ribbon',
    shape: { length: 4.1, height: 0.3, width: 0.12, peak: 0.32, tailSize: 0.58, dorsal: 0.36, sail: 0.22, pectoral: 0.24 },
    palette: { body: '#459e6d', belly: '#d7f7be', accent: '#62ffe0' },
    pattern: 'iridescent',
    patternScale: 1,
    glow: 0.55,
    speed: 2.9,
    schooling: false,
    giant: true,
    altitude: [10, 24],
    swimFrequency: 4.5,
    weight: 0.35,
  },

  // --- Glacial Ice Shelf ---
  {
    id: 'ice-silver',
    name: 'Frost herring',
    shape: { length: 0.86, height: 0.25, width: 0.12, peak: 0.36, tailSize: 0.36, dorsal: 0.14, sail: 0, pectoral: 0.1 },
    palette: { body: '#89b4db', belly: '#f2faff', accent: '#ffffff' },
    pattern: 'gradient',
    patternScale: 1,
    glow: 0.25,
    speed: 3.9,
    schooling: true,
    altitude: [5, 22],
    swimFrequency: 14,
    weight: 3.2,
  },
  {
    id: 'ice-royal',
    name: 'Glacier angel',
    shape: { length: 1.55, height: 0.64, width: 0.13, peak: 0.38, tailSize: 0.34, dorsal: 0.2, sail: 0.52, pectoral: 0.16 },
    palette: { body: '#2c5ba8', belly: '#d6ecff', accent: '#75e8ff' },
    pattern: 'stripes',
    patternScale: 2.5,
    glow: 0.35,
    speed: 2.4,
    schooling: false,
    altitude: [5, 20],
    swimFrequency: 6.2,
    weight: 1.5,
  },
  {
    id: 'ice-whale',
    name: 'Aurora glider',
    shape: { length: 6.0, height: 0.28, width: 0.16, peak: 0.32, tailSize: 0.58, dorsal: 0.38, sail: 0.3, pectoral: 0.34 },
    palette: { body: '#bde6ff', belly: '#ffffff', accent: '#5effc7' },
    pattern: 'ghost',
    patternScale: 1,
    glow: 0.9,
    speed: 3.1,
    schooling: false,
    giant: true,
    altitude: [11, 25],
    swimFrequency: 3.6,
    weight: 0.35,
  },

  // --- Amber Sandstone Canyon ---
  {
    id: 'canyon-copper',
    name: 'Ochre chromis',
    shape: { length: 0.92, height: 0.34, width: 0.14, peak: 0.38, tailSize: 0.32, dorsal: 0.18, sail: 0, pectoral: 0.12 },
    palette: { body: '#c46b2f', belly: '#ffdfa8', accent: '#fff1cc' },
    pattern: 'bands',
    patternScale: 3,
    glow: 0,
    speed: 3.3,
    schooling: true,
    altitude: [3, 16],
    swimFrequency: 12,
    weight: 3.0,
  },
  {
    id: 'canyon-puffer',
    name: 'Mesa puffer',
    shape: { length: 1.38, height: 0.66, width: 0.62, peak: 0.45, tailSize: 0.26, dorsal: 0.1, sail: 0, pectoral: 0.2 },
    palette: { body: '#c99b52', belly: '#fdf2d4', accent: '#3d2412' },
    pattern: 'spots',
    patternScale: 7,
    glow: 0,
    speed: 1.8,
    schooling: false,
    altitude: [3, 12],
    swimFrequency: 8,
    weight: 1.4,
  },
  {
    id: 'canyon-gold',
    name: 'Sunlit slopfish',
    shape: { length: 3.8, height: 0.4, width: 0.16, peak: 0.36, tailSize: 0.44, dorsal: 0.28, sail: 0.18, pectoral: 0.2 },
    palette: { body: '#e9b854', belly: '#fff2cf', accent: '#ff6e9c' },
    pattern: 'iridescent',
    patternScale: 1,
    glow: 0.5,
    speed: 3.1,
    schooling: false,
    giant: true,
    altitude: [8, 20],
    swimFrequency: 5.5,
    weight: 0.4,
  },

  // --- Amethyst Crystal Grotto ---
  {
    id: 'crystal-prism',
    name: 'Quartz shimmer',
    shape: { length: 0.88, height: 0.32, width: 0.12, peak: 0.36, tailSize: 0.38, dorsal: 0.2, sail: 0.14, pectoral: 0.14 },
    palette: { body: '#8f69ff', belly: '#f0e5ff', accent: '#ff85f5' },
    pattern: 'iridescent',
    patternScale: 1,
    glow: 1.15,
    speed: 3.3,
    schooling: true,
    altitude: [4, 18],
    swimFrequency: 11,
    weight: 3.0,
  },
  {
    id: 'crystal-mandarin',
    name: 'Amethyst mandarin',
    shape: { length: 1.25, height: 0.36, width: 0.22, peak: 0.34, tailSize: 0.36, dorsal: 0.32, sail: 0.1, pectoral: 0.22 },
    palette: { body: '#5a2fd4', belly: '#ff96e0', accent: '#62ffe7' },
    pattern: 'spots',
    patternScale: 11,
    glow: 0.9,
    speed: 2.5,
    schooling: false,
    altitude: [3, 15],
    swimFrequency: 9.5,
    weight: 1.7,
  },
  {
    id: 'crystal-seraph',
    name: 'Prism seraph',
    shape: { length: 4.8, height: 0.34, width: 0.13, peak: 0.3, tailSize: 0.6, dorsal: 0.42, sail: 0.32, pectoral: 0.3 },
    palette: { body: '#e59eff', belly: '#ffffff', accent: '#75e8ff' },
    pattern: 'ghost',
    patternScale: 1,
    glow: 1.35,
    speed: 3.0,
    schooling: false,
    giant: true,
    altitude: [9, 23],
    swimFrequency: 4.0,
    weight: 0.38,
  },

  // --- Iridescent Twilight Basin ---
  {
    id: 'twilight-pearl',
    name: 'Opal tetra',
    shape: { length: 0.84, height: 0.28, width: 0.12, peak: 0.36, tailSize: 0.36, dorsal: 0.16, sail: 0.08, pectoral: 0.12 },
    palette: { body: '#a884c9', belly: '#fff2fb', accent: '#ffb0de' },
    pattern: 'iridescent',
    patternScale: 1,
    glow: 0.75,
    speed: 3.4,
    schooling: true,
    altitude: [4, 18],
    swimFrequency: 12.5,
    weight: 3.1,
  },
  {
    id: 'twilight-sail',
    name: 'Dusk ribbonfin',
    shape: { length: 1.65, height: 0.68, width: 0.12, peak: 0.38, tailSize: 0.38, dorsal: 0.2, sail: 0.54, pectoral: 0.16 },
    palette: { body: '#4a3d80', belly: '#ffd2ea', accent: '#a8e8ff' },
    pattern: 'stripes',
    patternScale: 2.0,
    glow: 0.6,
    speed: 2.3,
    schooling: false,
    altitude: [5, 19],
    swimFrequency: 6.2,
    weight: 1.6,
  },
  {
    id: 'twilight-manta',
    name: 'Velvet leviathan',
    shape: { length: 6.2, height: 0.26, width: 0.16, peak: 0.32, tailSize: 0.62, dorsal: 0.38, sail: 0.3, pectoral: 0.34 },
    palette: { body: '#e6b8ff', belly: '#fff7fc', accent: '#ff96c5' },
    pattern: 'iridescent',
    patternScale: 1,
    glow: 0.9,
    speed: 3.0,
    schooling: false,
    giant: true,
    altitude: [11, 25],
    swimFrequency: 3.4,
    weight: 0.36,
  },
] as const;

const byId = new Map(SPECIES.map((s) => [s.id, s]));

export function getSpecies(id: string): Species {
  const s = byId.get(id);
  if (!s) throw new Error(`E_SPECIES_UNKNOWN: ${id}`);
  return s;
}
