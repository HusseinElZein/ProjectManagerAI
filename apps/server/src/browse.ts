/**
 * Directory browsing for the "link a folder" picker. The browser cannot see the
 * machine's paths, so the server lists directories on request. Only directory
 * names are exposed — never file contents — and every real link still goes
 * through the validated `resolveFolder` path.
 *
 * When no path is given the listing starts where linking makes sense: the
 * user's home folder on a machine run, or the projects mount inside a container.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { badRequest, notFound } from './errors.js';

export interface DirEntry {
  name: string;
  /** Absolute path of the directory, as this machine sees it. */
  path: string;
}

export interface DirListing {
  /** The listed directory, or null when the machine's roots are listed. */
  path: string | null;
  /** The parent directory, or null when there is none. */
  parent: string | null;
  entries: DirEntry[];
}

const MAX_ENTRIES = 2000;

const inContainer = existsSync('/.dockerenv') || Boolean(process.env.KUBERNETES_SERVICE_HOST);

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/** The browsing starting points: drives on Windows, the root on everything else. */
async function roots(): Promise<DirListing> {
  if (process.platform !== 'win32') return { path: null, parent: null, entries: [{ name: '/', path: '/' }] };
  const entries: DirEntry[] = [];
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const drive = `${letter}:\\`;
    if (await isDirectory(drive)) entries.push({ name: `${letter}:`, path: drive });
  }
  return { path: null, parent: null, entries };
}

/** Lists the subdirectories of a folder. No path lists the natural starting folder. */
export async function listDirectory(rawPath: string | undefined, listRoots = false): Promise<DirListing> {
  if (listRoots) return roots();
  if (rawPath === undefined || rawPath.trim() === '') {
    // On the user's machine, start in the home folder. In a container the only
    // useful place is the projects mount.
    let start = os.homedir();
    if (inContainer && (await isDirectory('/projects'))) start = '/projects';
    if (!(await isDirectory(start))) return roots();
    return listDirectory(start);
  }
  const resolved = path.resolve(rawPath.trim());
  let real: string;
  try {
    real = await fs.realpath(resolved);
  } catch {
    // The parent is offered so the picker can offer "go up one level" from a folder that vanished.
    const parent = path.dirname(resolved);
    throw notFound(`No folder was found at "${rawPath}"`, { parent: parent === resolved ? null : parent });
  }
  if (!(await isDirectory(real))) throw badRequest(`"${rawPath}" is not a folder`);
  let entries;
  try {
    entries = await fs.readdir(real, { withFileTypes: true });
  } catch (error) {
    throw badRequest(`"${real}" cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const dirs: DirEntry[] = [];
  for (const entry of entries) {
    const child = path.join(real, entry.name);
    // Symlinks are resolved by stat so a broken link does not land in the list.
    if (entry.isDirectory() || (entry.isSymbolicLink() && (await isDirectory(child)))) {
      dirs.push({ name: entry.name, path: child });
    }
    if (dirs.length >= MAX_ENTRIES) break;
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const parent = path.dirname(real);
  return { path: real, parent: parent === real ? null : parent, entries: dirs };
}
