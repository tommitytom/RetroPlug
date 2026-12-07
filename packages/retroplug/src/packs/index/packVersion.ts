// Pack versions and ids as native reads them (host/packs/PackManifest.cpp isPackVersion and isPackId): versions are
// MAJOR.MINOR.PATCH, decimal, no leading zero, each part at most nine digits, no prerelease. The index client orders
// versions and checks ids with these.
const PART = "(0|[1-9][0-9]{0,8})";
const VERSION = new RegExp(`^${PART}\\.${PART}\\.${PART}$`);
const PACK_ID = /^[a-z][a-z0-9-]{0,63}$/;

export function isPackVersion(v: string): boolean {
  return VERSION.test(v);
}

/** A pack id: one to 64 characters of a-z, 0-9 and dash, the first a letter (native's isPackId). */
export function isIndexPackId(id: string): boolean {
  return PACK_ID.test(id);
}

/** Negative, zero or positive as `a` is older than, equal to or newer than `b`; both must be pack versions. */
export function comparePackVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
