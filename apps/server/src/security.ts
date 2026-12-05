/**
 * Request hardening for a local, unauthenticated service:
 * - Host header must be loopback or explicitly allowed (defeats DNS rebinding).
 * - A browser Origin, when present, must be same-origin (defeats cross-site
 *   writes). Non-browser clients such as scripts send no Origin.
 * These checks do not make the service safe to expose to a network.
 */
import type { IncomingHttpHeaders } from 'node:http';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function hostnameOf(host: string | undefined): string | null {
  if (!host) return null;
  let value = host.trim().toLowerCase();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? value : value.slice(0, end + 1);
  }
  const colon = value.indexOf(':');
  return colon === -1 ? value : value.slice(0, colon);
}

export function isAllowedHost(headers: IncomingHttpHeaders, allowedHosts: readonly string[]): boolean {
  const hostname = hostnameOf(headers.host);
  return hostname !== null && (LOOPBACK.has(hostname) || allowedHosts.includes(hostname));
}

export function isAllowedOrigin(headers: IncomingHttpHeaders): boolean {
  const origin = headers.origin;
  if (origin === undefined) return true;
  return origin.trim() === `http://${headers.host?.trim()}` || origin.trim() === `https://${headers.host?.trim()}`;
}
