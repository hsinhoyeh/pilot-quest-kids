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
   * Dev only (?test=1 reads it; map look design, component 1). Returns [] until #233 (map look G1)
   * implements it as the RGBA bytes of the w × h canvas block at (x, y), read after re-rendering the last frame.
   */
  readPixels(x: number, y: number, w: number, h: number): number[];
}
