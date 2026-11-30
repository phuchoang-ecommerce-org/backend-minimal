#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: b2-metrics-summary.mjs <result-dir>');
const rows = readFileSync(`${dir}/metrics.ndjson`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
const analysis = existsSync(`${dir}/analysis.json`) ? JSON.parse(readFileSync(`${dir}/analysis.json`, 'utf8')) : null;
const aligned = analysis?.measurementFirstUtc
  ? rows.filter((row) => row.at_utc >= analysis.measurementFirstUtc && row.at_utc <= analysis.measurementLastUtc) : rows;
const value = (row, meter, statistic = 'VALUE') => row.measurements?.[meter]?.[statistic] ?? null;
const maximum = (meter, statistic = 'VALUE') => {
  const numbers = aligned.map((row) => value(row, meter, statistic)).filter((n) => typeof n === 'number');
  return numbers.length ? Math.max(...numbers) : null;
};
const hostCpuValues = aligned.map((row) => value(row, 'system.cpu.usage')).filter((n) => typeof n === 'number').sort((a, b) => a - b);
const hostCpuMedian = hostCpuValues.length ? (hostCpuValues[Math.floor((hostCpuValues.length - 1) / 2)]
  + hostCpuValues[Math.floor(hostCpuValues.length / 2)]) / 2 : null;
const delta = (meter, statistic) => {
  if (aligned.length < 2) return null;
  const first = value(aligned[0], meter, statistic);
  const last = value(aligned.at(-1), meter, statistic);
  return typeof first === 'number' && typeof last === 'number' ? last - first : null;
};
const report = { samples: aligned.length, firstUtc: aligned[0]?.at_utc || null, lastUtc: aligned.at(-1)?.at_utc || null,
  appCpuMaxPercent: maximum('process.cpu.usage') === null ? null : maximum('process.cpu.usage') * 100,
  hostCpuMedianPercent: hostCpuMedian === null ? null : hostCpuMedian * 100,
  hostCpuMaxPercent: maximum('system.cpu.usage') === null ? null : maximum('system.cpu.usage') * 100,
  hostCpuSamplesAtLeast90Percent: hostCpuValues.filter((n) => n >= 0.9).length,
  jvmMemoryUsedMaxMiB: maximum('jvm.memory.used') === null ? null : maximum('jvm.memory.used') / 1048576,
  gcTotalDeltaMs: delta('jvm.gc.pause', 'TOTAL_TIME') === null ? null : delta('jvm.gc.pause', 'TOTAL_TIME') * 1000,
  threadsMax: maximum('jvm.threads.live'), poolActiveMax: maximum('hikaricp.connections.active'),
  poolPendingMax: maximum('hikaricp.connections.pending'), poolTimeoutDelta: delta('hikaricp.connections.timeout', 'COUNT'),
  poolPendingNonzeroSamples: aligned.filter((row) => value(row, 'hikaricp.connections.pending') > 0).length,
  poolAcquireP95Ms: null, lockWaitP95Ms: null, commitP95Ms: null };
writeFileSync(`${dir}/metrics-summary.json`, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify(report)}\n`);
