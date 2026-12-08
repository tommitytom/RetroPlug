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
  let file: FileHandle | undefined;
  return {
    async read(offset, length) {
      const buffer = new Uint8Array(length);
      let got = 0;
      try {
        file = file ?? await tjs.open(path, "r");
        while (got < length) {
          const n = await file.read(buffer.subarray(got), offset + got);
          if (n === null || n === 0) break;
          got += n;
        }
      } catch (e) {
        throw new Error(`could not read ${path}: ${e instanceof Error ? e.message : String(e)}`);
      }
      return buffer.subarray(0, got);
    },
    async close() {
      const f = file;
      file = undefined;
      if (f) await f.close();
    },
  };
}
