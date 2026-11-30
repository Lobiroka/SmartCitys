import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryBytes, MiB, budgetMiB, verdict } from './etl-benchmark-metrics.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--check') || args.length > 1) throw new Error('Use npm run etl:benchmark [-- --check].');
const exec = promisify(execFile);
const cancellation = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => cancellation.abort());
const docker = async (parameters, options = {}) => (await exec('docker', parameters, {
  cwd: root, maxBuffer: 32 * MiB, timeout: 120_000, signal: cancellation.signal, ...options,
})).stdout.trim();

async function main() {
  try {
    await docker(['compose', 'version']);
    const endpoint = (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST)
      || JSON.parse(await docker(['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}']));
    if (!/^(unix:|npipe:)/.test(endpoint)) throw new Error('Use Docker local por unix socket ou named pipe; contextos remotos nao sao aceitos.');
    const info = JSON.parse(await docker(['info', '--format', '{{json .}}']));
    if (info.OSType !== 'linux') throw new Error('Ative containers Linux no Docker.');
    // Bancos locais e build ficam FORA do orcamento de 1536 MiB da ETL.
    if (info.MemTotal < 4 * 1024 ** 3) throw new Error('Disponibilize ao menos 4 GiB para o Docker local (ETL + bancos de teste + build).');
  } catch (error) {
    throw new Error(`Docker Linux indisponivel ou sem capacidade: ${error.message}. Instale/inicie Docker Desktop; nenhum teste real foi executado.`);
  }
  const runId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomBytes(4).toString('hex');
  const project = 'smartcitys-etl-bench-' + randomBytes(6).toString('hex');
  const dir = path.join(root, 'test-results', 'etl-benchmark', runId);
  mkdirSync(dir, { recursive: true });
  const emptyEnv = path.join(dir, 'empty.env');
  writeFileSync(emptyEnv, '# Ensaio isolado: nao carregar .env do projeto.\n');
  const base = ['compose', '--project-name', project, '--env-file', emptyEnv,
    '-f', path.join(root, 'pipelines/recife/compose.benchmark.yml')];
  const compose = (parameters, options) => docker([...base, ...parameters], options);
  await compose(['config', '--quiet']);
  const model = JSON.parse(await compose(['config', '--format', 'json']));
  const server = model.services['prefect-server'];
  const runner = model.services['etl-runner'];
  if (Number(server.mem_limit) !== 512 * MiB || Number(runner.mem_limit) !== 1024 * MiB
    || Number(server.memswap_limit) !== Number(server.mem_limit)
    || Number(runner.memswap_limit) !== Number(runner.mem_limit)
    || server.ports?.some(port => port.host_ip !== '127.0.0.1')
    || model.services.mongo.ports?.length || model.services.postgres.ports?.length
    || runner.environment.MONGODB_URI !== 'mongodb://mongo:27017/IBGE'
    || runner.environment.DATABASE_URL !== 'postgresql://etl_benchmark:local_disposable_only@postgres:5432/etl_benchmark') {
    throw new Error('Compose diverge dos limites ou do isolamento previstos. Nenhum container iniciado.');
  }
  if (args.includes('--check')) {
    console.log('Docker Linux e Compose validos. Nenhum container iniciado.');
    return;
  }
  const report = { project, startedAt: new Date().toISOString(), budgetMiB,
    nominalHostReserveMiB: 512, databaseMemoryExcluded: true,
    peaks: { prefectMiB: 0, runnerMiB: 0, combinedMiB: 0 }, samples: 0, runs: [],
    verdict: 'inconclusive', limitations: [
      'CPU limitada a 2 vCPUs no total; nao reproduz creditos/CPU/disco do Lightsail.',
      'Banco Mongo/PostgreSQL local simula provedores externos; nao mede latencia Atlas/Neon.',
      'Soma simultanea por amostragem; pico individual do cgroup quando acessivel.',
      'Reserva nominal de 512 MiB para SO nao e medicao do SO do Lightsail.',
    ] };
  const csv = path.join(dir, 'memory.csv');
  writeFileSync(csv, 'timestamp,run,service,memoryMiB,cpuPercent\n');
  let monitoring = false;
  let currentRun = 0;
  const ids = new Map();
  const samplesByRun = new Map();
  let monitorPromise;
  async function sample() {
    for (const service of ['prefect-server', 'etl-runner']) {
      const id = await compose(['ps', '-a', '-q', service]);
      if (id) ids.set(service, id);
      else ids.delete(service);
    }
    if (!ids.size) return;
    const lines = await docker(['stats', '--no-stream', '--format', '{{json .}}', ...ids.values()]);
    let combined = 0;
    let count = 0;
    let activeRunner = false;
    for (const line of lines.split('\n').filter(Boolean)) {
      const stat = JSON.parse(line);
      if (!stat.MemUsage || stat.MemUsage.startsWith('--')) continue;
      const service = [...ids].find(([, id]) => id.startsWith(stat.ID))?.[0];
      if (!service) continue;
      const memoryMiB = memoryBytes(stat.MemUsage.split('/')[0]) / MiB;
      const cpu = Number(stat.CPUPerc.replace('%', ''));
      if (!Number.isFinite(cpu)) throw new Error('Amostra de CPU invalida.');
      combined += memoryMiB;
      count++;
      if (service === 'etl-runner' && memoryMiB > 0) activeRunner = true;
      const key = service === 'prefect-server' ? 'prefectMiB' : 'runnerMiB';
      report.peaks[key] = Math.max(report.peaks[key], memoryMiB);
      appendFileSync(csv, `${new Date().toISOString()},${currentRun},${service},${memoryMiB.toFixed(3)},${cpu}\n`);
    }
    if (count) {
      report.samples++;
      if (activeRunner) samplesByRun.set(currentRun, (samplesByRun.get(currentRun) ?? 0) + 1);
      report.peaks.combinedMiB = Math.max(report.peaks.combinedMiB, combined);
    }
  }
  async function states(includeCgroup = true) {
    const result = [];
    // Uma falha de startup pode acontecer antes da primeira amostra.
    for (const service of ['prefect-server', 'etl-runner']) {
      const id = await compose(['ps', '-a', '-q', service]);
      if (id) ids.set(service, id);
      else ids.delete(service);
    }
    for (const [service, id] of ids) {
      const state = JSON.parse(await docker(['inspect', '--format', '{{json .State}}', id]));
      const record = { service, oomKilled: state.OOMKilled, exitCode: state.ExitCode, status: state.Status };
      if (includeCgroup && state.Status === 'running') {
        try {
          const metrics = await docker(['exec', id, 'sh', '-c',
            'cat /sys/fs/cgroup/memory.events 2>/dev/null; printf "\\nPEAK "; cat /sys/fs/cgroup/memory.peak 2>/dev/null || cat /sys/fs/cgroup/memory/memory.max_usage_in_bytes 2>/dev/null']);
          record.cgroupOomKills = Number(/^oom_kill\s+(\d+)/m.exec(metrics)?.[1] ?? 0);
          record.oomKilled ||= record.cgroupOomKills > 0;
          const peak = /PEAK\s+(\d+)/.exec(metrics);
          if (peak) {
            record.kernelPeakMiB = Number(peak[1]) / MiB;
            const key = service === 'prefect-server' ? 'prefectMiB' : 'runnerMiB';
            report.peaks[key] = Math.max(report.peaks[key], record.kernelPeakMiB);
          }
        } catch { record.cgroupUnavailable = true; }
      }
      result.push(record);
    }
    return result;
  }
  async function validateData() {
    const sql = `SELECT json_build_object(
      'indicators', (SELECT count(*) FROM public.recife_populacao_saneamento),
      'boundaries', (SELECT count(*) FROM public.recife_bairros_limites),
      'areas', (SELECT count(*) FROM public.recife_inundacao_sgb),
      'missingGeometry', (SELECT count(*) FROM public.recife_populacao_saneamento i
        LEFT JOIN public.recife_bairros_limites l USING(codigo_bairro) WHERE l.geometria IS NULL),
      'invalidSanitation', (SELECT count(*) FROM public.recife_populacao_saneamento
        WHERE percentual_rede_esgoto < 0 OR percentual_rede_esgoto > 100));`;
    const silver = JSON.parse(await compose(['exec', '-T', 'postgres', 'psql', '-U', 'etl_benchmark', '-d', 'etl_benchmark', '-Atc', sql]));
    const bronze = JSON.parse(await compose(['exec', '-T', 'mongo', 'mongosh', '--quiet', '--eval',
      `const b=db.getSiblingDB('IBGE'); print(JSON.stringify(Object.fromEntries(['RECIFE_POPULACAO_BAIRROS','RECIFE_SANEAMENTO_TOTAL','RECIFE_SANEAMENTO_REDE_GERAL','RECIFE_BAIRROS_LIMITES','RECIFE_INUNDACAO_SGB'].map(n=>[n,b.getCollection(n).countDocuments({tipo:'bronze_snapshot'})]))));`]));
    return { silver, bronze, valid: silver.indicators > 0 && silver.indicators === silver.boundaries
      && silver.areas > 0 && silver.missingGeometry === 0 && silver.invalidSanitation === 0
      && Object.values(bronze).every(count => count > 0) };
  }
  try {
    console.log('Construindo imagem e iniciando bancos descartaveis. Build fora da medicao.');
    await compose(['build', 'prefect-server'], { timeout: 30 * 60_000 });
    await compose(['up', '-d', '--wait', '--wait-timeout', '180', 'mongo', 'postgres'], { timeout: 240_000 });
    monitoring = true;
    monitorPromise = (async () => {
      while (monitoring) {
        try { await sample(); } catch (error) {
          report.samplingErrors ??= [];
          report.samplingErrors.push(error.message);
        }
        if (monitoring) await new Promise(resolve => setTimeout(resolve, 1000));
      }
    })();
    await compose(['up', '-d', '--no-build', '--wait', '--wait-timeout', '300', 'prefect-server'], { timeout: 360_000 });
    const published = await compose(['port', 'prefect-server', '4200']);
    if (!/^127\.0\.0\.1:\d+$/.test(published)) throw new Error('Porta Prefect fora do loopback local.');
    const api = async (endpoint, body, allowMissing = false) => {
      const response = await fetch(`http://${published}/api/${endpoint}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.any([cancellation.signal, AbortSignal.timeout(10_000)]),
      });
      if (allowMissing && response.status === 404) return null;
      if (!response.ok) throw new Error(`Prefect respondeu HTTP ${response.status}.`);
      return response.json();
    };
    await compose(['up', '-d', '--no-build', '--no-deps', 'etl-runner']);
    let deployment;
    const registrationDeadline = Date.now() + 120_000;
    while (!deployment && Date.now() < registrationDeadline) {
      deployment = await api('deployments/name/ETL%20Smart%20City%20Recife/recife-benchmark', undefined, true);
      if (!deployment) await new Promise(resolve => setTimeout(resolve, 2000));
    }
    if (!deployment) throw new Error('Runner nao registrou o deployment em 120s.');
    for (currentRun = 1; currentRun <= 2; currentRun++) {
      console.log(`Carga completa ${currentRun}/2 com dados publicos reais; limite conjunto: ${budgetMiB} MiB.`);
      const started = Date.now();
      let flowRun = await api(`deployments/${deployment.id}/create_flow_run`, { name: `benchmark-${currentRun}` });
      const deadline = Date.now() + 20 * 60_000;
      while (!['COMPLETED', 'FAILED', 'CRASHED', 'CANCELLED'].includes(flowRun.state?.type)) {
        if (Date.now() >= deadline) throw new Error(`Carga ${currentRun} excedeu 20 minutos; resultado inconclusivo.`);
        const activeStates = await states(false);
        if (activeStates.some(state => state.oomKilled || state.status !== 'running')) {
          throw new Error('Prefect ou runner parou durante a carga; conferir OOM no relatorio.');
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
        flowRun = await api(`flow_runs/${flowRun.id}`);
      }
      const exitCode = flowRun.state.type === 'COMPLETED' ? 0 : 1;
      const log = await compose(['logs', '--no-color', 'etl-runner']);
      writeFileSync(path.join(dir, `run-${currentRun}.log`), log);
      const run = { exitCode, flowRunId: flowRun.id, flowState: flowRun.state.type,
        durationSeconds: (Date.now() - started) / 1000,
        states: await states(), samples: samplesByRun.get(currentRun) ?? 0,
        memoryError: /OutOfMemoryError|Java heap space|GC overhead limit exceeded|MemoryError/.test(log), dataValid: false };
      report.runs.push(run);
      if (exitCode !== 0 || run.states.some(state => state.oomKilled || (state.service === 'prefect-server' && state.status !== 'running'))) break;
      run.data = await validateData();
      run.dataValid = run.data.valid;
      if (!run.dataValid) break;
    }
    if (report.runs.length === 2 && report.runs.every(run => run.dataValid)) {
      const [first, second] = report.runs.map(run => run.data);
      report.sameSourceSnapshotCounts = JSON.stringify(first.bronze) === JSON.stringify(second.bronze);
      report.silverCountsStable = ['indicators', 'boundaries', 'areas'].every(key => first.silver[key] === second.silver[key]);
      if (report.sameSourceSnapshotCounts && !report.silverCountsStable) report.runs[1].dataValid = false;
    }
  } catch (error) {
    report.error = error.message;
  } finally {
    monitoring = false;
    await monitorPromise;
    try {
      report.finalStates = await states();
      writeFileSync(path.join(dir, 'prefect.log'), await compose(['logs', '--no-color', 'prefect-server']));
    } catch (error) { report.inspectionError = error.message; }
    report.verdict = verdict(report.runs, report.peaks, report.samples);
    if (report.finalStates?.some(state => state.oomKilled)) report.verdict = 'insufficient-for-this-configuration';
    if (report.samplingErrors?.length && report.verdict === 'candidate-requires-lightsail-validation') report.verdict = 'inconclusive';
    report.finishedAt = new Date().toISOString();
    // Somente recursos criados por esta execucao, nunca projetos/volumes existentes.
    if (!/^smartcitys-etl-bench-[a-f0-9]{12}$/.test(project)) throw new Error('Projeto de limpeza invalido.');
    try { await compose(['down', '--volumes', '--remove-orphans'], { timeout: 180_000, signal: undefined }); }
    catch (error) { report.cleanupError = error.message; }
    writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`Resultado: ${report.verdict}\nRelatorio: ${path.join(dir, 'report.json')}`);
    if (report.verdict !== 'candidate-requires-lightsail-validation') process.exitCode = 1;
  }
}

await main().catch(error => { console.error(error.message); process.exitCode = 1; });
