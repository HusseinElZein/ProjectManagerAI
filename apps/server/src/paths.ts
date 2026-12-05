/**
 * Path confinement. Every path that reaches the filesystem is derived here
 * from a project root and a user-supplied relative path, and is verified to
 * stay inside the root even when symlinks are involved.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from './errors.js';

/** True when `child` is located inside `parent` (and is not `parent` itself). */
export function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function invalid(message: string): ApiError {
  return new ApiError(400, 'INVALID_PATH', message);
}

/**
 * Turns a project-relative path (forward slashes) into segments, refusing
 * anything that could escape: absolute paths, drive letters, `..`, NUL bytes.
 */
export function toSegments(relative: string): string[] {
  if (typeof relative !== 'string' || relative.length === 0 || relative.length > 1024) throw invalid('Path must be a non-empty string');
  if (relative.includes('\0')) throw invalid('Path contains a NUL byte');
  if (relative.startsWith('/') || relative.startsWith('\\')) throw invalid('Path must be relative to the project root');
  if (/^[a-zA-Z]:/.test(relative)) throw invalid('Path must be relative to the project root');
  const segments = relative.split(/[\\/]+/).filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0) throw invalid('Path must name a file');
  for (const segment of segments) {
    if (segment === '..') throw invalid('Path must not contain ".."');
  }
  return segments;
}

/** Real path of the nearest existing ancestor of `target`, plus the remaining non-existing segments. */
async function realAncestor(target: string): Promise<{ real: string; rest: string[] }> {
  let current = target;
  const rest: string[] = [];
  for (;;) {
    try {
      return { real: await fs.realpath(current), rest };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}

/**
 * Resolves a project-relative path to an absolute path that is guaranteed to
 * be inside `root`. Symlinked segments are followed and rejected when they
 * leave the root. The returned path is the real one when the target exists.
 */
export async function resolveInside(root: string, relative: string): Promise<string> {
  const segments = toSegments(relative);
  const candidate = path.resolve(root, ...segments);
  if (candidate === root) throw invalid('Path must name a file');
  if (!isInside(path.resolve(root), candidate)) throw invalid('Path is outside the project');
  try {
    const { real, rest } = await realAncestor(candidate);
    const resolved = rest.length > 0 ? path.resolve(real, ...rest) : real;
    if (!isInside(root, resolved)) throw invalid('Path leaves the project through a symbolic link');
    return resolved;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if ((error as NodeJS.ErrnoException).code === 'EACCES') throw new ApiError(403, 'PATH_FORBIDDEN', 'Path is not accessible');
    throw error;
  }
}

/** POSIX-style project-relative path for display and storage. */
export function toProjectRelative(root: string, absolute: string): string {
  return path.relative(root, absolute).split(path.sep).join('/');
}

export async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}
