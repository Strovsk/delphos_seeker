import type { StageView } from './dotField'

const reach = 380
const strongest = 0.8
const fullSpeed = 0.002
const risePace = 70
const fallPace = 260
const longestPause = 50

export class ZoomGlow {
  private x = 0
  private y = 0
  private strength = 0
  private zoom = 0
  private before = 0

  focus(x: number, y: number): void {
    this.x = x
    this.y = y
  }

  follow({ zoom }: StageView): boolean {
    const now = performance.now()
    const elapsed = Math.max(1, Math.min(longestPause, now - this.before))
    const speed = this.zoom > 0 ? Math.abs(Math.log(zoom / this.zoom)) / elapsed : 0
    const wanted = Math.min(1, speed / fullSpeed)
    const pace = wanted > this.strength ? risePace : fallPace
    this.strength += (wanted - this.strength) * (1 - Math.exp(-elapsed / pace))
    if (wanted === 0 && this.strength < 0.01) this.strength = 0
    this.zoom = zoom
    this.before = now
    return this.strength > 0
  }

  at(x: number, y: number): number {
    if (this.strength === 0) return 0
    const near = 1 - Math.hypot(x - this.x, y - this.y) / reach
    return near > 0 ? near ** 1.5 * strongest * this.strength : 0
  }
}
