// The web globals the pack index client and its tests use: txiki's fetch, Response, AbortController and WebCrypto
// (deps/dpf.js/deps/lv_binding_js/deps/txiki/src/js/polyfills). Declared for the shell only.
// packages/core/ts/runtime.d.ts stays the packages' runtime contract, which the device's mquickjs (no fetch) also
// meets, so none of this goes there.
// This file has no imports or exports, so its declarations are global.

declare class AbortSignal {
  readonly aborted: boolean;
  addEventListener(type: "abort", listener: () => void): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

declare class AbortController {
  constructor();
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}

declare class Headers {
  get(name: string): string | null;
}

declare class Request {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
}

declare class ReadableStream {
  constructor(source: { pull(controller: { enqueue(v: Uint8Array): void; close(): void }): void | Promise<void> });
}

declare class Response {
  constructor(
    body?: string | Uint8Array | ReadableStream | null,
    init?: { status?: number; headers?: Record<string, string> },
  );
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Headers;
  readonly body: {
    getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> };
  } | null;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

declare function fetch(
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
): Promise<Response>;

declare class CryptoKey {
  readonly type: string;
}

interface CryptoKeyPair {
  readonly publicKey: CryptoKey;
  readonly privateKey: CryptoKey;
}

declare const crypto: {
  randomUUID(): string;
  subtle: {
    generateKey(algorithm: { name: string }, extractable: boolean, usages: string[]): Promise<CryptoKeyPair>;
    exportKey(format: "raw", key: CryptoKey): Promise<ArrayBuffer>;
    importKey(format: "raw", data: Uint8Array, algorithm: { name: string }, extractable: boolean,
              usages: string[]): Promise<CryptoKey>;
    sign(algorithm: string | { name: string }, key: CryptoKey, data: Uint8Array): Promise<ArrayBuffer>;
    verify(algorithm: string | { name: string }, key: CryptoKey, signature: Uint8Array,
           data: Uint8Array): Promise<boolean>;
    digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
  };
};

declare function atob(data: string): string;
declare function btoa(data: string): string;
