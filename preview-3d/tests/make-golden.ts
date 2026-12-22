import { writeFileSync } from 'node:fs';
import { makeToggles, pilotToggles, runTrace } from './trace';

const TICKS = 2400;
const traces = [
  ...[1, 2, 3].map((s) => runTrace(s, makeToggles(s, TICKS), TICKS)),
  ...[4, 5].map((s) => runTrace(s, pilotToggles(s, TICKS), TICKS)),
];
writeFileSync(new URL('../../shared/golden-trace.json', import.meta.url), JSON.stringify({ ticks: TICKS, traces }) + '\n');
console.log(traces.map((t) => `seed ${t.seed}: ${t.events.length} events`).join('\n'));
