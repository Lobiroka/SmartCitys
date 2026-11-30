export const MiB = 1024 ** 2;
export const budgetMiB = 1536;

export function memoryBytes(value) {
  const match = /^([0-9]+(?:\.[0-9]+)?)\s*(B|KiB|MiB|GiB|kB|MB|GB)$/.exec(value.trim());
  if (!match) throw new Error(`Unidade de memoria invalida: ${value}`);
  const units = { B: 1, KiB: 1024, MiB, GiB: 1024 ** 3, kB: 1000, MB: 1000 ** 2, GB: 1000 ** 3 };
  return Number(match[1]) * units[match[2]];
}

export function verdict(runs, peaks, samples) {
  if (runs.some(run => run.memoryError || run.states?.some(state => state.oomKilled))) return 'insufficient-for-this-configuration';
  if (runs.length !== 2 || runs.some(run => run.exitCode !== 0 || !run.dataValid || run.samples < 3)
    || samples < 3 || !(peaks.prefectMiB > 0 && peaks.runnerMiB > 0)) return 'inconclusive';
  if (peaks.prefectMiB >= 512 * 0.85 || peaks.runnerMiB >= 1024 * 0.85
    || peaks.combinedMiB >= budgetMiB * 0.85) return 'completed-with-little-headroom';
  return 'candidate-requires-lightsail-validation';
}
