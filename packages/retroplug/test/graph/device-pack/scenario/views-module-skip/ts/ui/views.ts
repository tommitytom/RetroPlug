// A package's views: the desktop's code, so a call the engine lacks is fine here.
export function shown(row: number): boolean {
  return Number.isInteger(row);
}
