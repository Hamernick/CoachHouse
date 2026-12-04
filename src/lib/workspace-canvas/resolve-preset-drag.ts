type Dimensions = { width: number; height: number }

/** Call after the pointer has cleared the gesture's movement threshold. */
export function resolvePresetDrag<T extends Dimensions>(choices: readonly T[], start: T, dx: number, dy: number): T {
  const travel = Math.hypot(dx, dy)
  if (!travel) return start

  // A long drag can cross several presets and should land at the closest corner.
  const distance = (choice: T) => Math.hypot(start.width + dx - choice.width, start.height + dy - choice.height)
  const closest = choices.reduce((best, choice) => distance(choice) < distance(best) ? choice : best, start)
  if (closest !== start) return closest

  // A short deliberate drag can reach the next preset without crossing half the canvas gap.
  let next = start
  let bestProgress = 0
  for (const choice of choices) {
    const width = choice.width - start.width
    const height = choice.height - start.height
    const gap = Math.hypot(width, height)
    if (!gap) continue
    const projection = (dx * width + dy * height) / gap
    if (projection < travel * 0.5) continue
    const progress = projection / gap
    if (progress > bestProgress) {
      next = choice
      bestProgress = progress
    }
  }
  // Some legacy Board layouts have different content at identical dimensions.
  if (next === start && choices.every(choice => choice.width === start.width && choice.height === start.height)) {
    const step = Math.sign(Math.abs(dx) >= Math.abs(dy) ? dx : dy)
    return choices[choices.indexOf(start) + step] ?? start
  }
  return next
}

/** Pointer travel is in screen pixels. Keep a small dead band on either side of a preset boundary. */
export function resolveGripPreset<T extends Dimensions>(
  choices: readonly T[], start: T, current: T, dx: number, dy: number, zoom: number,
) {
  const travel = Math.hypot(dx, dy)
  if (travel < 6) return start
  if (travel < 12) return current
  const x = dx / zoom
  const y = dy / zoom
  const next = resolvePresetDrag(choices, start, x, y)
  if (next === current || current === start) return next
  const backX = current.width - next.width
  const backY = current.height - next.height
  const gap = Math.hypot(backX, backY)
  if (!gap) return next
  const margin = 6 / (gap * zoom)
  return resolvePresetDrag(choices, start, x + backX * margin, y + backY * margin) === next ? next : current
}
