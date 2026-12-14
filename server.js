'use strict';
// Halyard Freight quote desk: a tiny local web server using only Node.js built-ins.
// It serves the four files in ./public and nothing else. It has no database and
// makes no outbound network calls.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');

const ROUTES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/parser.js': ['parser.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

const SECURITY_HEADERS = {
  // The page may load only its own files and may not contact any server.
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, ...SECURITY_HEADERS });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const hostName = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  if (!ALLOWED_HOSTS.has(hostName)) {
    return send(res, 403, 'text/plain; charset=utf-8', 'Forbidden');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
  }

  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/favicon.ico') {
    res.writeHead(204, SECURITY_HEADERS);
    return res.end();
  }
  const route = ROUTES[pathname];
  if (!route) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');

  fs.readFile(path.join(PUBLIC_DIR, route[0]), (err, data) => {
    if (err) return send(res, 500, 'text/plain; charset=utf-8', 'Could not read ' + route[0]);
    send(res, 200, route[1], req.method === 'HEAD' ? undefined : data);
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Is the quote desk already running in another window?`);
    console.error(`Close that window, or start on another port with:  $env:PORT=3001; node server.js`);
  } else {
    console.error('Server error:', err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Halyard Freight quote desk is running at http://localhost:${PORT}`);
  console.log('Press Ctrl+C to stop it.');
});
