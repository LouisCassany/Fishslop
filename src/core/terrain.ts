/** Minimal interface implemented by OpenWorld for O(1) continuous height queries. */
export interface TerrainSampler {
  heightAt(x: number, z: number): number;
}
