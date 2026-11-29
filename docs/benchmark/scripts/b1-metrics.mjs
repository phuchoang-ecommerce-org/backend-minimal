import { createWriteStream } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const loginUrl = process.env.B1_APP_URL || 'http://127.0.0.1:8080/auth/login';
const metricsUrl = process.env.B1_METRICS_URL || 'http://127.0.0.1:8081/actuator/metrics';
const output = process.env.B1_METRICS_FILE;
const seconds = Number(process.env.B1_DURATION_SECONDS || 720);
const intervalSeconds = Number(process.env.B1_INTERVAL_SECONDS || 15);
if (!output || !Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
  throw new Error('Set B1_METRICS_FILE and positive duration/interval seconds');
}

const meters = [
  'http.server.requests', 'process.cpu.usage', 'system.cpu.usage',
  'jvm.memory.used', 'jvm.gc.pause', 'jvm.threads.live',
  'hikaricp.connections.active', 'hikaricp.connections.idle',
  'hikaricp.connections.pending', 'hikaricp.connections.timeout',
  'hikaricp.connections.acquire',
];
const stream = createWriteStream(output, { flags: 'wx', mode: 0o600 });
let token;
let tokenUntil = 0;

async function accessToken() {
  if (token && Date.now() < tokenUntil) return token;
  const response = await fetch(loginUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      login: process.env.B1_ADMIN_LOGIN || 'b1.admin@example.test',
      password: process.env.B1_ADMIN_PASSWORD || 'B0SyntheticOnly2026!',
    }),
  });
  if (!response.ok) throw new Error(`B1 synthetic Admin login returned HTTP ${response.status}`);
  const body = await response.json();
  token = body.accessToken;
  if (!token) throw new Error('B1 synthetic Admin login omitted accessToken');
  tokenUntil = Date.now() + 600_000;
  return token;
}

async function sample() {
  const bearer = await accessToken();
  const sampleAt = new Date().toISOString();
  const values = {};
  for (const meter of meters) {
    const response = await fetch(`${metricsUrl}/${meter}`, { headers: { Authorization: `Bearer ${bearer}` } });
    if (response.status === 404) { values[meter] = null; continue; }
    if (!response.ok) throw new Error(`B1 metric ${meter} returned HTTP ${response.status}`);
    const body = await response.json();
    values[meter] = Object.fromEntries((body.measurements || []).map(({ statistic, value }) => [statistic, value]));
  }
  stream.write(`${JSON.stringify({ at_utc: sampleAt, measurements: values })}\n`);
}

try {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const started = Date.now();
    await sample();
    await delay(Math.max(0, intervalSeconds * 1000 - (Date.now() - started)));
  }
} finally {
  stream.end();
}
