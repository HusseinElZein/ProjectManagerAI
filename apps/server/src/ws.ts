/**
 * Project-scoped WebSocket: pushes snapshots to browsers. A connecting client
 * receives the current snapshot immediately, so reconnecting clients reload
 * without any extra request.
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { isAllowedHost, isAllowedOrigin } from './security.js';
import type { ProjectHub } from './store.js';

const HEARTBEAT_MS = 30_000;

function attachSession(hub: ProjectHub, socket: WebSocket, project: string): void {
  let unsubscribe: (() => void) | null = null;
  let heartbeat: NodeJS.Timeout | null = null;
  socket.on('error', () => undefined);
  socket.on('close', () => {
    unsubscribe?.();
    if (heartbeat) clearInterval(heartbeat);
  });
  void (async () => {
    const store = await hub.project(project);
    await store.refresh();
    const send = (payload: unknown) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(payload));
    };
    unsubscribe = hub.subscribe(store.project.id, (event) => send(event));
    send({ type: 'snapshot', snapshot: store.snapshot() });
    heartbeat = setInterval(() => {
      if (socket.readyState === socket.OPEN) socket.ping();
    }, HEARTBEAT_MS);
  })().catch(() => {
    socket.close(4404, 'Project not found');
  });
}

export function attachWebSocket(server: Server, hub: ProjectHub, allowedHosts: readonly string[], log: { info: (obj: unknown, message?: string) => void; warn: (obj: unknown, message?: string) => void }): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const project = url.searchParams.get('project');
    if (url.pathname !== '/ws' || !project || !isAllowedHost(request.headers, allowedHosts) || !isAllowedOrigin(request.headers)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      log.info({ project }, 'WebSocket client connected');
      attachSession(hub, ws, project);
    });
  });
  wss.on('error', (error) => log.warn({ err: error }, 'WebSocket server error'));
  return wss;
}
