/**
 * Linked folders. The user points the application at a repository or any
 * folder; the six document files are found in it automatically.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ALL_DOCUMENT_KINDS, DOCUMENT_FILES, type DocumentKind } from '@pm/core';
import { ApiError, badRequest, conflict, notFound } from './errors.js';

export interface ProjectInfo {
  id: string;
  name: string;
  /** Absolute, real path of the folder. */
  dir: string;
}

const SKIPPED_DIRECTORIES = new Set([
  'node_modules', 'vendor', 'bower_components', 'dist', 'build', 'out', 'target', 'bin', 'obj', '__pycache__',
  '.venv', 'venv', 'env', 'coverage', '.next', '.nuxt', '.cache', '.turbo', '.parcel-cache', 'pkg', 'cmake-build-debug',
]);

/** Maximum depth when looking for document files below the folder root. */
const DETECT_DEPTH = 3;
const MAX_CANDIDATES = 200;

/** Up to 200 files below a folder with one of the given extensions. Shallow and symlink-free. */
export async function findCandidates(dir: string, extensions: string[], maxDepth = DETECT_DEPTH): Promise<string[]> {
  const found: string[] = [];
  const walk = async (current: string, depth: number): Promise<void> => {
    if (found.length >= MAX_CANDIDATES) return;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (found.length >= MAX_CANDIDATES) return;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name) || depth >= maxDepth) continue;
        await walk(path.join(current, entry.name), depth + 1);
      } else if (extensions.includes(path.extname(entry.name).toLowerCase())) {
        found.push(path.relative(dir, path.join(current, entry.name)).split(path.sep).join('/'));
      }
    }
  };
  await walk(dir, 0);
  return found;
}

function slug(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'project';
}

/** Finds the six document files: at the folder root, otherwise anywhere below it (shallow search). */
export async function detectDocuments(dir: string): Promise<Partial<Record<DocumentKind, string>>> {
  const files: Partial<Record<DocumentKind, string>> = {};
  const byBase = new Map<string, DocumentKind>();
  for (const kind of ALL_DOCUMENT_KINDS) {
    if (await exists(path.join(dir, DOCUMENT_FILES[kind]))) files[kind] = DOCUMENT_FILES[kind];
    else byBase.set(DOCUMENT_FILES[kind].toLowerCase(), kind);
  }
  if (byBase.size === 0) return files;
  for (const candidate of await findCandidates(dir, ['.json', '.md', '.markdown'])) {
    const base = path.basename(candidate).toLowerCase();
    const kind: DocumentKind | undefined = byBase.get(base);
    if (kind) {
      files[kind] = candidate;
      byBase.delete(base);
    }
    if (byBase.size === 0) break;
  }
  return files;
}

async function statOf(target: string): Promise<import('node:fs').Stats | null> {
  try {
    return await fs.stat(target);
  } catch {
    return null;
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export interface LinkedFolder {
  id: string;
  info: ProjectInfo;
  files: Partial<Record<DocumentKind, string>>;
}

/**
 * Validates a user-supplied folder path and prepares it for linking.
 * `taken(id)` reports whether an id is already used by a different folder.
 */
export async function resolveFolder(rawPath: string, taken: (id: string) => string | undefined): Promise<LinkedFolder> {
  const trimmed = rawPath.trim();
  if (!trimmed) throw badRequest('Enter the path of a folder');
  if (trimmed.startsWith('~')) {
    return resolveFolder(path.join(os.homedir(), trimmed.slice(1)), taken);
  }
  const absolute = path.resolve(trimmed);
  let real: string;
  try {
    real = await fs.realpath(absolute);
  } catch {
    throw notFound(`No folder was found at "${trimmed}"`);
  }
  const stat = await fs.stat(real).catch(() => null);
  if (!stat?.isDirectory()) throw badRequest(`"${trimmed}" is not a folder`);
  const base = slug(path.basename(real) || 'project');
  let id = base;
  for (let counter = 2; taken(id) !== undefined && taken(id) !== real; counter++) id = `${base}-${counter}`;
  if (taken(id) === real) throw conflict(`"${real}" is already linked`, 'ALREADY_LINKED');
  return { id, info: { id, name: path.basename(real) || real, dir: real }, files: await detectDocuments(real) };
}

export { badRequest };
