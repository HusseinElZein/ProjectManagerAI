/**
 * REST API. Every browser edit goes through the same validated store
 * operations, so all writes share validation and conflict handling.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { ALL_DOCUMENT_KINDS, JSON_DOCUMENT_KINDS, isJsonDocumentKind, type DocumentKind, type JsonDocumentKind, type MarkdownDocumentKind } from '@pm/core';
import { badRequest, notFound } from './errors.js';
import { listDirectory } from './browse.js';
import { findCandidates } from './projects.js';
import type { PreferenceStore } from './prefs.js';
import type { ProjectHub } from './store.js';

export interface AppContext {
  hub: ProjectHub;
  prefs: PreferenceStore;
}

const PROJECT = z.string().min(1).max(1024);
const KIND = z.enum(ALL_DOCUMENT_KINDS);
const JSON_KIND = z.enum(JSON_DOCUMENT_KINDS);

const CONTENT_TYPES: Record<string, { type: string; inline: boolean }> = {
  '.png': { type: 'image/png', inline: true },
  '.jpg': { type: 'image/jpeg', inline: true },
  '.jpeg': { type: 'image/jpeg', inline: true },
  '.gif': { type: 'image/gif', inline: true },
  '.webp': { type: 'image/webp', inline: true },
  '.avif': { type: 'image/avif', inline: true },
  '.svg': { type: 'image/svg+xml', inline: true },
  '.ico': { type: 'image/x-icon', inline: true },
  '.woff': { type: 'font/woff', inline: true },
  '.woff2': { type: 'font/woff2', inline: true },
  '.md': { type: 'text/plain; charset=utf-8', inline: true },
  '.markdown': { type: 'text/plain; charset=utf-8', inline: true },
  '.txt': { type: 'text/plain; charset=utf-8', inline: true },
  '.csv': { type: 'text/plain; charset=utf-8', inline: true },
  '.json': { type: 'text/plain; charset=utf-8', inline: true },
  '.pdf': { type: 'application/pdf', inline: false },
};

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.') || what}: ${issue.message}`).join('; ');
    throw badRequest(`Invalid ${what}: ${problems}`, result.error.issues);
  }
  return result.data;
}

async function listProjects(hub: ProjectHub) {
  const projects = [];
  for (const linked of hub.list()) {
    try {
      const snapshot = await hub.snapshot(linked.id);
      projects.push({
        id: linked.id,
        name: linked.name,
        path: linked.path,
        documents: Object.fromEntries(
          ALL_DOCUMENT_KINDS.map((kind) => {
            const state = snapshot.files[kind];
            return [kind, { file: state.file, status: state.status, exists: state.exists }];
          }),
        ),
      });
    } catch (error) {
      // A folder that was moved or is not readable stays listed; it can be removed.
      projects.push({
        id: linked.id,
        name: linked.name,
        path: linked.path,
        unavailable: error instanceof Error ? error.message : String(error),
        documents: {},
      });
    }
  }
  return { projects };
}

export function registerApi(app: FastifyInstance, ctx: AppContext): void {
  const { hub, prefs } = ctx;

  app.get('/api/health', async () => ({ status: 'ok' }));

  /** Directory listing for the folder picker. Names only, no file contents. */
  app.get('/api/fs', async (request) => {
    const { path: folder, roots: rootsParam } = parse(
      z.object({ path: z.string().max(4096).optional(), roots: z.enum(['1', 'true']).optional() }),
      request.query,
      'query',
    );
    return listDirectory(folder, rootsParam !== undefined);
  });

  app.get('/api/projects', async () => listProjects(hub));

  app.post('/api/projects', async (request, reply) => {
    const { path: folder } = parse(z.object({ path: z.string().min(1).max(4096) }), request.body ?? {}, 'body');
    const linked = await hub.link(folder);
    return reply.status(201).send({ id: linked.id, snapshot: linked.snapshot, projects: (await listProjects(hub)).projects });
  });

  app.delete('/api/projects', async (request) => {
    const { id } = parse(z.object({ id: PROJECT }), request.query, 'query');
    if (!(await hub.unlink(id))) throw notFound('This project is not linked');
    return listProjects(hub);
  });

  app.get('/api/project', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const snapshot = await hub.snapshot(project);
    const linked = prefs.get(snapshot.project);
    return {
      snapshot,
      preferences: { path: linked?.path ?? '', name: linked?.name ?? snapshot.name, files: linked?.files ?? {} },
    };
  });

  app.post('/api/project/init', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const { kind } = parse(z.object({ kind: KIND, confirm: z.literal(true) }), request.body ?? {}, 'body');
    return { snapshot: await hub.initialize(project, kind) };
  });

  app.put('/api/project/file-map', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const { kind, path: file } = parse(z.object({ kind: KIND, path: z.string().min(1).max(1024).nullable() }), request.body ?? {}, 'body');
    return { snapshot: await hub.mapFile(project, kind, file) };
  });

  app.get('/api/project/candidates', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const { kind } = parse(z.object({ kind: KIND }), request.query, 'query');
    const store = await hub.project(project);
    const extensions = isJsonDocumentKind(kind) ? ['.json'] : ['.md', '.markdown'];
    return { files: await findCandidates(store.project.dir, extensions) };
  });

  app.post('/api/project/ops', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const body = parse(
      z.object({ kind: JSON_KIND, operations: z.array(z.unknown()).min(1).max(500), revision: z.string().optional() }),
      request.body ?? {},
      'body',
    );
    return hub.write(project, body.kind, { type: 'ops', operations: body.operations, revision: body.revision });
  });

  app.put('/api/project/document', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const body = parse(z.object({ kind: KIND, content: z.unknown(), revision: z.string().nullable() }), request.body ?? {}, 'body');
    if (isJsonDocumentKind(body.kind)) {
      if (typeof body.content !== 'object' || body.content === null || Array.isArray(body.content)) throw badRequest('content must be a document object');
      const result = await hub.write(project, body.kind, { type: 'replace', content: body.content, revision: body.revision ?? '' });
      return { snapshot: result.snapshot, written: result.written, failed: result.failed, notes: result.notes };
    }
    if (typeof body.content !== 'string') throw badRequest('content must be the Markdown source text');
    return { snapshot: await hub.writeMarkdown(project, body.kind as MarkdownDocumentKind, body.content, body.revision) };
  });

  /** Archives items out of a structured document and into the project's archive file. */
  app.post('/api/project/archive', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const body = parse(
      z.object({ kind: JSON_KIND, ids: z.array(z.string().min(1).max(64)).min(1).max(500) }),
      request.body ?? {},
      'body',
    );
    return hub.archive(project, body.kind, body.ids);
  });

  /** Undoes a recent archive while its short undo window is open. */
  app.post('/api/project/archive-undo', async (request) => {
    const { project } = parse(z.object({ project: PROJECT }), request.query, 'query');
    const body = parse(z.object({ undoId: z.string().min(1).max(128) }), request.body ?? {}, 'body');
    return { snapshot: await hub.undoArchive(project, body.undoId) };
  });

  app.get('/api/project/file', async (request, reply) => {
    const { project, path: file } = parse(z.object({ project: PROJECT, path: z.string().min(1).max(1024) }), request.query, 'query');
    const { abs, size } = await hub.resolveFile(project, file);
    const known = CONTENT_TYPES[path.extname(abs).toLowerCase()];
    if (!known) throw notFound('This file type is not served');
    reply.header('Content-Type', known.type);
    reply.header('Content-Length', size);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    reply.header('Cache-Control', 'no-store');
    if (!known.inline) reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(abs))}`);
    return reply.send(await fs.readFile(abs));
  });
}

export { CONTENT_TYPES };
