import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryBytes, MiB, verdict } from './etl-benchmark-metrics.mjs';

test('converte unidades Docker sem confundir decimal e binario; rejeita amostra ausente', () => {
  assert.equal(memoryBytes('1.5GiB'), 1536 * MiB);
  assert.equal(memoryBytes('512MiB'), 512 * MiB);
  assert.equal(memoryBytes('12MB'), 12_000_000);
  assert.throws(() => memoryBytes('--'));
});
const passed = { exitCode: 0, dataValid: true, samples: 10, states: [{ oomKilled: false }] };
const peaks = { prefectMiB: 200, runnerMiB: 600, combinedMiB: 800 };
test('nunca aprova carga incompleta, banco invalido, pouca medicao ou OOM', () => {
  assert.equal(verdict([passed], peaks, 20), 'inconclusive');
  assert.equal(verdict([passed, { ...passed, dataValid: false }], peaks, 20), 'inconclusive');
  assert.equal(verdict([passed, passed], peaks, 0), 'inconclusive');
  assert.equal(verdict([passed, { ...passed, samples: 0 }], peaks, 20), 'inconclusive');
  assert.equal(verdict([passed, passed], { ...peaks, runnerMiB: 0 }, 20), 'inconclusive');
  assert.equal(verdict([{ states: [{ oomKilled: true }] }], peaks, 0), 'insufficient-for-this-configuration');
  assert.equal(verdict([{ memoryError: true }], peaks, 0), 'insufficient-for-this-configuration');
});
test('sucesso com pouca folga nao e recomendacao de compra', () => {
  assert.equal(verdict([passed, passed], { ...peaks, runnerMiB: 950 }, 20), 'completed-with-little-headroom');
  assert.equal(verdict([passed, passed], peaks, 20), 'candidate-requires-lightsail-validation');
});
