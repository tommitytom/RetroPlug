// This host's pack platform and roots (__rp_packHost, host/js/PackLoaderCore.cpp), or undefined on a host that
// installs no pack (a bare runtime; the pure test tier without a stub).
export interface PackHostInfo {
  readonly platform: string;
  readonly data: string;
  readonly cache: string;
}

export function packHostInfo(): PackHostInfo | undefined {
  const hook = (globalThis as { __rp_packHost?: () => string }).__rp_packHost;
  if (!hook) return undefined;
  try {
    return JSON.parse(hook()) as PackHostInfo;
  } catch {
    return undefined;
  }
}
