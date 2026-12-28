/** Places in a list as runs, as most of what belongs together was put there one after the other: from, how many, from, how many... */
export function runsOf(count: number, has: (i: number) => boolean) {
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    if (!has(i)) continue
    if (out.length && out.at(-2)! + out.at(-1)! === i) out[out.length - 1]++
    else out.push(i, 1)
  }
  return out
}

/** The places again. Those that aren't in the list are left out, as anybody can write a file. */
export function* placesIn(runs: readonly number[] = [], count: number) {
  for (let i = 0; i + 1 < runs.length; i += 2) for (let at = Math.max(0, runs[i]); at < Math.min(count, runs[i] + runs[i + 1]); at++) yield at
}
