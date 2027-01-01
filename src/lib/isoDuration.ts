/** "PT1M6S" or "PT15.767S" in whole seconds; 0 when it is neither. */
export function isoSeconds(iso = ''): number {
  const [, h = 0, m = 0, s = 0] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(iso) ?? []
  return Math.round(Number(h) * 3600 + Number(m) * 60 + Number(s))
}
