// Optional local test instrumentation; import before the bundled backend.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { mkdirSync, appendFileSync } from 'node:fs';
if (process.env.NODE_ENV === 'production') throw new Error('Local metrics instrumentation is not intended for public production');
mkdirSync('test-results/load', { recursive: true });
const file = process.env.LOAD_METRICS_FILE || 'test-results/load/backend-metrics.jsonl';
const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();
let previousCpu = process.cpuUsage(), previousTime = performance.now();
const timer = setInterval(() => {
  const now = performance.now(), cpu = process.cpuUsage();
  const usage = (cpu.user - previousCpu.user + cpu.system - previousCpu.system) / 1000;
  appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid,
    cpuPercentOfOneCore: usage / (now - previousTime) * 100,
    ...process.memoryUsage(), eventLoopP95Ms: histogram.percentile(95) / 1e6,
    eventLoopMaxMs: histogram.max / 1e6 })}\n`);
  histogram.reset(); previousCpu = cpu; previousTime = now;
}, 5000);
timer.unref();
