/** Interfaces on things in the world are measured in metres, so theirs need more digits. */
export const sizeText = (size: [number, number]) => size.map((x) => (Math.max(...size) < 12 ? x.toFixed(2) : String(Math.round(x)))).join(' × ')
