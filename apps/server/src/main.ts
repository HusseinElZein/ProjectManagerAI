import { attachWebSocket } from './ws.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const { app, hub } = await buildApp({ config, logger: true });
attachWebSocket(app.server, hub, config.allowedHosts, app.log);
await app.listen({ host: config.host, port: config.port });
app.log.info(`Project Manager listening on http://${config.host}:${config.port}`);
