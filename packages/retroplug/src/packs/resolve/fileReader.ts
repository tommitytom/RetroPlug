// A RomReader over a file on disk (txiki). It opens on the first read; callers close it in a `finally`.
import type { RomReader } from "./matchRom";

interface FileHandle {
  read(buffer: Uint8Array, offset?: number): Promise<number | null>;
  close(): Promise<void>;
}
declare const tjs: {
  open(path: string, flags: string): Promise<FileHandle>;
};

export function fileRangeReader(path: string): RomReader & { close(): Promise<void> } {
  let opening: Promise<FileHandle> | undefined;
  return {
    async read(offset, length) {
      try {
        const buffer = new Uint8Array(length);
        opening = opening ?? tjs.open(path, "r");
        const file = await opening;
        let got = 0;
        while (got < length) {
          const n = await file.read(buffer.subarray(got), offset + got);
          if (n === null || n === 0) break;
          got += n;
        }
        // A copy when short, so a big window over a small file does not keep its whole buffer alive.
        return got < length ? buffer.slice(0, got) : buffer;
      } catch (e) {
        throw new Error(`could not read ${path}: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    async close() {
      const pending = opening;
      opening = undefined;
      if (!pending) return;
      let file: FileHandle;
      try {
        file = await pending;
      } catch {
        return;
      }
      await file.close();
    },
  };
}
