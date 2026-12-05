import path from 'node:path';
import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { ZodIssue } from 'zod';
import { ApiError } from './errors.js';
import { loadConfig, type Config } from './config.js';
import { PreferenceStore } from './prefs.js';
import { ProjectHub } from './store.js';
import { registerApi } from './routes.js';
import { isAllowedHost, isAllowedOrigin } from './security.js';

export interface BuiltApp {
  app: FastifyInstance;
  hub: ProjectHub;
  config: Config;
}

export async function buildApp(options: { config?: Config; logger?: boolean } = {}): Promise<BuiltApp> {
  const config = options.config ?? loadConfig();
  const app = Fastify({
    logger: options.logger ? { level: process.env.LOG_LEVEL ?? 'info' } : false,
    bodyLimit: config.maxBodyBytes,
    trustProxy: false,
  });

  const prefs = new PreferenceStore(config.prefsFile, app.log);
  await prefs.load();
  const hub = new ProjectHub(config, prefs, app.log);
  await hub.start();
  app.addHook('onClose', async () => hub.stop());

  app.addHook('onRequest', async (request, reply) => {
    if (!isAllowedHost(request.headers, config.allowedHosts)) {
      return reply.status(403).send({ error: { code: 'HOST_NOT_ALLOWED', message: 'This Host header is not accepted by the server.' } });
    }
    if (!isAllowedOrigin(request.headers)) {
      return reply.status(403).send({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin requests are not accepted.' } });
    }
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) } });
    }
    const issues = (error as { issues?: ZodIssue[] }).issues;
    if (Array.isArray(issues)) {
      return reply.status(400).send({ error: { code: 'INVALID_INPUT', message: 'Invalid request.', details: issues } });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status < 500) {
      return reply.status(status).send({ error: { code: 'BAD_REQUEST', message: (error as Error).message } });
    }
    request.log.error({ err: error }, 'Unhandled error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'The server could not complete the request.' } });
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Unknown API route.' } });
    }
    if (config.staticDir && request.method === 'GET') {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.' } });
  });

  registerApi(app, { hub, prefs });

  const staticDir = config.staticDir && existsSync(path.join(config.staticDir, 'index.html')) ? config.staticDir : null;
  if (staticDir) {
    await app.register(fastifyStatic, {
      root: staticDir,
      wildcard: false,
      index: ['index.html'],
      setHeaders: (res, file) => {        if (file.includes(`${path.sep}assets${path.sep}`)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
  } else {
    app.log.warn('No frontend build found; serving the API only. Set WEB_DIST or build apps/web.');
  }

  return { app, hub, config };
}
