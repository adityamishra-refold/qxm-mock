// Local entry point: npm start
import http from 'node:http';
import { handle } from './app.js';
import { CREDENTIALS } from './seed.js';
import { backend } from './store.js';

const PORT = Number(process.env.PORT || 4010);
const HOST = process.env.HOST || '0.0.0.0';

http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'internal_error', message: err.message } }));
  });
}).listen(PORT, HOST, () => {
  console.log(`QXM mock sandbox running on http://localhost:${PORT}  (storage: ${backend})`);
  console.log(`  console:  http://localhost:${PORT}/`);
  console.log(`  openapi:  http://localhost:${PORT}/openapi.json`);
  console.log(`  token:    POST http://localhost:${PORT}/oauth/token (client_id=${CREDENTIALS.client_id})`);
});
