// The package's portable core, which the scan does see.
export function whole(n: number): boolean {
  return typeof n === "number" && Math.floor(n) === n;
}
