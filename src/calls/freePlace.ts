export interface Obstacle {
  at: number
  size: number
}

export function meanOf(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length
}

export function freePlace(wanted: number, size: number, gap: number, obstacles: Obstacle[]): number {
  const roomFor = (obstacle: Obstacle) => (obstacle.size + size) / 2 + gap
  const isFree = (place: number) => obstacles.every((obstacle) => Math.abs(place - obstacle.at) >= roomFor(obstacle) - 0.01)
  const beside = obstacles.flatMap((obstacle) => [obstacle.at - roomFor(obstacle), obstacle.at + roomFor(obstacle)])
  const free = [wanted, ...beside].filter(isFree)
  return free.sort((one, other) => Math.abs(one - wanted) - Math.abs(other - wanted))[0]
}
