import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  host: string;
  port: number;
  /** Absolute path of the JSON file holding optional preferences such as file mappings. */
  prefsFile: string;
  /** Directory with the built frontend, or null when only the API is served. */
  staticDir: string | null;
  /** Additional hostnames accepted in the Host header (loopback names are always accepted). */
  allowedHosts: string[];
  maxFileBytes: number;
  maxBodyBytes: number;
  /** Time to wait after the last file event before re-reading a project. */
  debounceMs: number;
  /** Poll files at this interval as a fallback for missed OS events. 0 turns polling off. */
  watchPollMs: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));

function intEnv(value: string | undefined, fallback: number, minimum = 1): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const prefsFile = path.resolve(env.PREFS_FILE ?? path.join(process.cwd(), 'data', 'prefs.json'));
  const staticCandidates = env.WEB_DIST
    ? [path.resolve(env.WEB_DIST)]
    : [path.resolve(here, '../../web/dist'), path.resolve(process.cwd(), 'apps/web/dist')];
  const staticDir = staticCandidates[0] ?? null;
  return {
    host: env.HOST ?? '0.0.0.0',
    port: intEnv(env.PORT, 8090),
    prefsFile,
    staticDir,
    allowedHosts: (env.ALLOWED_HOSTS ?? '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
    maxFileBytes: intEnv(env.MAX_FILE_BYTES, 2 * 1024 * 1024),
    maxBodyBytes: intEnv(env.MAX_BODY_BYTES, 8 * 1024 * 1024),
    debounceMs: intEnv(env.DEBOUNCE_MS, 150),
    watchPollMs: intEnv(env.WATCH_POLL_MS, 1000, 0),
  };
}
