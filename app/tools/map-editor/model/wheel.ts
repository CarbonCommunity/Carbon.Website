/** Where the first part of the wheel starts in the game (degrees from the top). */
const START = -4.4

/** The angles each part goes from and to, clockwise from the top. */
export function anglesOf(slices: { size: number }[]) {
  const all = slices.reduce((sum, x) => sum + x.size, 0)
  let from = START
  return slices.map(({ size }) => {
    const part = { from, to: from + (size / all) * 360 }
    from = part.to
    return part
  })
}

/** Which part is that way from the middle. */
export function sliceAt(slices: { size: number }[], x: number, y: number) {
  const angle = ((Math.atan2(x, -y) * 180) / Math.PI - START + 720) % 360
  return Math.max(0, anglesOf(slices).findIndex((part) => angle < part.to - START))
}
