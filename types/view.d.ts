// types/view.d.ts — v1. The core ↔ view seam. Split from contracts.d.ts because it
// names DOM types; only tsconfig.json (DOM lib) includes it, never tsconfig.core.json.
import type { FrameModel, Tier, WorldQuery } from './contracts.js';

export interface View {
  init(canvas: HTMLCanvasElement, world: WorldQuery, modelId: string): void;
  render(frame: FrameModel, alpha: number): void;
  setTier(t: Tier): void;
  dispose(): void;
}
