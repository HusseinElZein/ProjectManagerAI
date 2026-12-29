// Local development: builds the shared package once, recompiles the server on change,
// restarts it, and serves the frontend with the Vite dev server (which proxies API and WebSocket).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bin = (name) => path.join(root, 'node_modules', '.bin', name);
const command = (file) => (process.platform === 'win32' ? `${file}.cmd` : file);

function run(label, file, args) {
  // Node 20+ refuses to spawn .cmd files without a shell; plain `node` is not in .bin at all.
  const child =
    file === 'node'
      ? spawn(process.execPath, args, { cwd: root, stdio: 'inherit' })
      : spawn(command(bin(file)), args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  child.on('exit', (code) => {
    console.log(`[dev] ${label} exited with code ${code ?? 0}`);
    shutdown(code ?? 0);
  });
  return child;
}

const children = [];
let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    try {
      child.kill();
    } catch {
      // Already gone.
    }
  }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const build = spawn(command(bin('tsc')), ['-p', 'packages/core'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
build.on('exit', (code) => {
  if (code !== 0) return shutdown(code);
  children.push(run('server compiler', 'tsc', ['-p', 'apps/server', '--watch']));
  setTimeout(() => {
    children.push(run('server', 'node', ['--watch', 'apps/server/dist/main.js']));
    children.push(run('web', 'vite', ['--config', 'apps/web/vite.config.ts']));
  }, 1500);
});
