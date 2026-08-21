import type { Container } from "pixi.js";

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const MIN_SCALE = 0.02;
const MAX_SCALE = 8;

/**
 * Camera of the graph.
 *
 * There is no "camera" in PixiJS: what moves is the world. This class
 * encapsulates the transform (position + scale) applied to the `Container` that
 * holds edges, nodes and labels, and offers the screen ↔ world conversion the
 * rest of the code needs for hit-testing and culling.
 *
 * A practical consequence of pan/zoom being just a container transform: moving
 * the camera requires no redrawing, only a new `render()`.
 */
export class Viewport {
  constructor(private readonly world: Container) {}

  get scale(): number {
    return this.world.scale.x;
  }

  toWorldX(screenX: number): number {
    return (screenX - this.world.x) / this.world.scale.x;
  }

  toWorldY(screenY: number): number {
    return (screenY - this.world.y) / this.world.scale.y;
  }

  toScreenX(worldX: number): number {
    return worldX * this.world.scale.x + this.world.x;
  }

  toScreenY(worldY: number): number {
    return worldY * this.world.scale.y + this.world.y;
  }

  panBy(dx: number, dy: number): void {
    this.world.x += dx;
    this.world.y += dy;
  }

  /** Zooms keeping the point under the cursor anchored in place. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const current = this.world.scale.x;
    const next = clamp(current * factor, MIN_SCALE, MAX_SCALE);
    if (next === current) return;

    const worldX = this.toWorldX(screenX);
    const worldY = this.toWorldY(screenY);

    this.world.scale.set(next);
    this.world.x = screenX - worldX * next;
    this.world.y = screenY - worldY * next;
  }

  /** Fits the given box on screen, with a margin. */
  fit(bounds: WorldBounds, screenWidth: number, screenHeight: number, padding = 48): void {
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxY - bounds.minY);

    const scale = clamp(
      Math.min(
        (screenWidth - padding * 2) / width,
        (screenHeight - padding * 2) / height
      ),
      MIN_SCALE,
      MAX_SCALE
    );

    this.world.scale.set(scale);
    this.world.x = screenWidth / 2 - ((bounds.minX + bounds.maxX) / 2) * scale;
    this.world.y = screenHeight / 2 - ((bounds.minY + bounds.maxY) / 2) * scale;
  }

  /**
   * Visible rectangle, in world coordinates. Used to discard off-screen labels
   * without having to test each one on the GPU.
   */
  visibleWorldRect(screenWidth: number, screenHeight: number): WorldBounds {
    return {
      minX: this.toWorldX(0),
      minY: this.toWorldY(0),
      maxX: this.toWorldX(screenWidth),
      maxY: this.toWorldY(screenHeight),
    };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
