// types/view.d.ts — v1. The core ↔ view seam. Split from contracts.d.ts because it
// names DOM types; only tsconfig.json (DOM lib) includes it, never tsconfig.core.json.
import type { FrameModel, Tier, WorldQuery } from './contracts.js';

export interface View {
  init(canvas: HTMLCanvasElement, world: WorldQuery, modelId: string): void;
  render(frame: FrameModel, alpha: number): void;
  setTier(t: Tier): void;
  dispose(): void;
  /** The three camera as last rendered (?test=1 reads it): column-major projection and world-inverse matrices, in three's axes (z south). */
  renderedCamera(): { readonly projection: readonly number[]; readonly worldInverse: readonly number[] } | null;
  /**
   * Dev only (?test=1 reads it; map look design, component 1): the RGBA bytes of the w × h block of
   * drawing-buffer pixels whose top-left corner is (x, y) from the canvas's top-left, top row first,
   * read after drawing the last frame again. [] before init.
   */
  readPixels(x: number, y: number, w: number, h: number): number[];
  /** Dev only (?test=1 reads it): the ground map's size, whether the detail texture is attached (high tier), and the anisotropy; null before init. */
  ground(): { readonly mapSize: number; readonly detail: boolean; readonly anisotropy: number } | null;
  /** Dev only (?test=1 reads it; #55): how many landmark photo patches the ground draws; null before init. */
  patches(): number | null;
}
