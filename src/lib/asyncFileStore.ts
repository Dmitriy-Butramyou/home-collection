import fs from 'fs';
import path from 'path';

export interface AsyncJsonWriter {
  schedule(data: unknown): void;
  flush(): Promise<void>;
}

/**
 * Debounced, serialized, atomic JSON file writer (write to .tmp then rename).
 * Prevents blocking the Node.js event loop and avoids corrupt JSON files on crash.
 */
export function createAsyncJsonWriter(
  filePath: string,
  options: { mode?: number; debounceMs?: number } = {}
): AsyncJsonWriter {
  const { mode, debounceMs = 150 } = options;
  let timer: NodeJS.Timeout | null = null;
  let pendingSerialized: string | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const performWrite = () => {
    const payload = pendingSerialized;
    if (payload === null) return;
    pendingSerialized = null;

    writeChain = writeChain
      .then(async () => {
        const dir = path.dirname(filePath);
        await fs.promises.mkdir(dir, { recursive: true });
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tmpPath, payload, {
          encoding: 'utf8',
          ...(mode !== undefined ? { mode } : {}),
        });
        if (mode !== undefined) {
          await fs.promises.chmod(tmpPath, mode).catch(() => {});
        }
        await fs.promises.rename(tmpPath, filePath);
      })
      .catch((err) => {
        console.error(`[AsyncFileStore] Failed writing ${path.basename(filePath)}:`, err);
      });
  };

  return {
    schedule(data: unknown) {
      pendingSerialized = JSON.stringify(data, null, 2);
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        performWrite();
      }, debounceMs);
      timer.unref();
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      performWrite();
      await writeChain;
    },
  };
}
