/**
 * Every tunable number for the seamless open-world underwater explorer lives here.
 * Biome spacing is tuned so cruising (~9 m/s) takes ~30 seconds between biome centers.
 */

export const WORLD = {
  /** Approximate spacing between neighboring Voronoi biome centers (metres). ~280 m / 9 m/s ≈ 31 s. */
  biomeSpacing: 280,
  /** Domain warp amplitude (metres) that makes biome borders curve organically. */
  biomeWarpAmp: 36,
  /** Blend half-width around Voronoi biome borders (metres). */
  biomeBlendWidth: 46,
  /** Chunk side length for streamed props, flora, landmarks, and colliders. */
  chunkSize: 80,
  /** Chunk radius loaded around the submarine (1 => 3×3 chunks = 240×240 m). */
  chunkRadius: 1,
  /** Sliding terrain mesh size and resolution per quality tier. */
  terrainSizeHigh: 216,
  terrainSegmentsHigh: 54,
  terrainSizeLow: 176,
  terrainSegmentsLow: 30,
  surfaceY: 42,
  /** Minimum clearance the sub and fish keep above the sea floor. */
  floorClearance: 1.5,
  /** Maximum height fish and the sub may reach below the surface. */
  ceilingY: 36,
  spawn: { x: 0, y: 12, z: 22 },
} as const;

export const SIM = {
  /** Fixed simulation step (seconds). */
  step: 1 / 60,
  /** Clamp for long frames (tab switch, debugger) so physics never explodes. */
  maxFrameDelta: 0.25,
} as const;

export const SUB = {
  /** Terminal cruise speed = thrust / drag = 18 / 2.0 = 9.0 m/s (~31 s between biomes). */
  thrust: 18,
  drag: 2.0,
  verticalThrust: 11.5,
  boostMultiplier: 1.65,
  turnRate: 3.1,
  radius: 1.6,
} as const;

export const FISH = {
  maxResidentsHigh: 96,
  maxResidentsLow: 52,
  /** Fish spawn inside this horizontal ring ahead/around the sub. */
  spawnMinDist: 16,
  spawnMaxDist: 62,
  /** Fish beyond this distance from the sub recycle into the new local biome. */
  despawnDist: 78,
  neighbourRadius: 5.5,
  separationRadius: 1.35,
  subAvoidRadius: 3.0,
} as const;

export const STORAGE_KEYS = {
  settings: 'fishslop.settings.v2',
} as const;

export const RENDER = {
  maxPixelRatio: 1.5,
  minPixelRatio: 0.65,
  shadowMapSize: 2048,
  fov: 62,
  cameraDistance: 8.5,
  cameraMinDistance: 4.5,
  cameraMaxDistance: 18,
} as const;
