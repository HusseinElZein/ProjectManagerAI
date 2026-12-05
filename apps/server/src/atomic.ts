import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Replaces a file's content by writing a sibling temporary file and renaming
 * it over the target, so readers never observe a half-written file. The
 * existing mode is preserved; Windows may briefly refuse the rename when
 * another process has the file open, so that case is retried.
 */
export async function writeFileAtomic(target: string, data: string): Promise<void> {
  const directory = path.dirname(target);
  const temporary = path.join(directory, `.${path.basename(target)}.pmai-${process.pid}-${Date.now().toString(36)}.tmp`);
  let mode: number | undefined;
  try {
    mode = (await fs.stat(target)).mode;
  } catch {
    mode = undefined;
  }
  try {
    await fs.writeFile(temporary, data, { mode: mode ?? 0o644, flag: 'wx' });
    if (mode !== undefined) await fs.chmod(temporary, mode);
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(temporary, target);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        const busy = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
        if (!busy || attempt >= 9) throw error;
        await sleep(20 * (attempt + 1));
      }
    }
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Short content hash used as a transient revision. It is never stored in project files. */
export function revisionOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 20);
}
