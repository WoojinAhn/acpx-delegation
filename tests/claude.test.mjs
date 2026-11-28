import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acpx from 'acpx/runtime';
import { createExecutionService } from '../plugins/rescue/scripts/lib/executions.mjs';
import { freshSubmitter, getProfile, inspectProvider, sessionConfigurator } from '../plugins/rescue/scripts/lib/providers.mjs';
import { preference } from '../plugins/rescue/scripts/lib/preferences.mjs';

const agentPath = fileURLToPath(new URL('./fixtures/claude.mjs', import.meta.url));
const cliPath = fileURLToPath(new URL('./cli.js', import.meta.resolve('acpx/runtime')));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t, { initialPlan = false, ttlMs = 30_000 } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), 'rescue-claude-'));
  const agentData = join(cwd, 'agent');
  const argv = [process.execPath, agentPath, agentData, ...(initialPlan ? ['initial-plan'] : [])];
  const profile = input => ({ ...getProfile(input), argv });
  const receipts = [];
  const submitCli = join(cwd, 'acpx-test-ttl.mjs');
  await writeFile(submitCli, `import { spawnSync } from 'node:child_process';\nconst result = spawnSync(process.execPath, [${JSON.stringify(cliPath)}, '--ttl', ${JSON.stringify(String(ttlMs / 1000))}, ...process.argv.slice(2)], { stdio: 'inherit' });\nif (result.error) throw result.error;\nprocess.exitCode = result.status ?? 1;\n`);
  const service = createExecutionService({ dataDir: join(cwd, 'integration'), acpx, getProfile: profile,
    configureSession: sessionConfigurator(cliPath), submitFresh: freshSubmitter(submitCli), ttlMs });
  const start = async input => {
    const receipt = await service.start({ provider: 'claude', cwd, prompt: 'hello', ...input });
    receipts.push(receipt);
    return receipt;
  };
  const calls = async () => {
    try { return (await readFile(join(agentData, 'calls.ndjson'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  t.after(async () => {
    const handled = new Set();
    for (const receipt of receipts.reverse()) {
      if (!receipt.handle || handled.has(receipt.handle.acpxRecordId)) continue;
      handled.add(receipt.handle.acpxRecordId);
      const runtime = acpx.createSharedAcpRuntime({ cwd,
        agentRegistry: acpx.createAgentRegistry({ overrides: { claude: argv } }), permissionMode: 'deny-all', authPolicy: 'skip' });
      try { await runtime.close({ handle: receipt.handle, reason: 'Owned Claude fixture cleanup' }); }
      finally { await runtime.shutdown(); }
    }
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, agentData, argv, service, start, calls,
    observe: receipt => service.observe({ id: receipt.id, cwd, timeoutMs: 5000 }) };
}

test('Claude inspection discovers exact models and effort without a prompt', async t => {
  const f = await fixture(t);
  const inspected = await inspectProvider({ provider: 'claude', cwd: f.cwd, acpx: {
    ...acpx,
    createAgentRegistry(options) {
      assert.deepEqual(options.overrides.claude, getProfile({ provider: 'claude', cwd: f.cwd }).argv);
      return acpx.createAgentRegistry({ overrides: { claude: f.argv } });
    },
  } });
  assert.equal(inspected.ok, true);
  assert.equal(inspected.inference, false);
  assert.deepEqual(inspected.models.map(model => model.id), ['default', 'fixture-a', 'fixture-b']);
  assert.equal(inspected.configOptions.find(option => option.category === 'thought_level').id, 'effort');
  assert.equal((await f.calls()).filter(call => call.method === 'session/new').length, 1);
  assert.equal((await f.calls()).filter(call => call.method === 'session/prompt').length, 0);
});

test('Claude rejects unadvertised exact model and effort before prompting', async t => {
  const f = await fixture(t);
  for (const options of [{ model: 'fixture-a,fixture-b' }, { model: 'fixture-a[high]' }, { model: 'fixture-a', effort: 'xhigh' }]) {
    const receipt = await f.start(options);
    assert.equal(receipt.ok, false, JSON.stringify(receipt));
    assert.equal(receipt.submission.stage, 'failed');
    assert.equal(receipt.submission.error.code, options.effort ? 'CONFIG_UNSUPPORTED' : 'ACP_MODEL_UNSUPPORTED');
  }
  await assert.rejects(f.start({ effort: 'invented' }), { code: 'EFFORT_UNSUPPORTED' });
  assert.equal((await f.calls()).filter(call => call.method === 'session/prompt').length, 0);
});

test('Claude fresh and resumed turns preserve exact choices and request-correlated results', async t => {
  const f = await fixture(t);
  const first = await f.start({ model: 'fixture-b', effort: 'high', access: 'read-only', prompt: 'first' });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.submission.stage, 'queued');
  assert.equal(first.nativeIdentity, 'provisional');
  const result = await f.observe(first);
  assert.equal(result.result?.status, 'completed', JSON.stringify(result));
  assert.equal(result.nativeIdentity, 'bound', JSON.stringify(result));
  assert.deepEqual(JSON.parse(result.report), { turn: 1, text: 'first', model: 'fixture-b', mode: 'plan', effort: 'high', permissions: {} });
  for (const changed of [{ model: 'fixture-a' }, { access: 'write' }, { effort: 'low' }]) {
    await assert.rejects(f.start({ resumeId: first.id, ...changed }), { code: 'SESSION_CHOICE_MISMATCH' });
  }
  const second = await f.start({ resumeId: first.id, prompt: 'second' });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(second.handle.acpxRecordId, first.handle.acpxRecordId);
  assert.equal(second.handle.backendSessionId, result.handle.backendSessionId);
  assert.notEqual(second.requestId, first.requestId);
  assert.equal(JSON.parse((await f.observe(second)).report).turn, 2);
  assert.equal((await f.observe(first)).report, result.report);
  assert.equal((await f.service.resumeCandidate({ cwd: f.cwd, provider: 'claude' })).receipt.id, second.id);
  const rows = await f.service.list({ cwd: f.cwd, provider: 'claude' });
  assert.equal(rows.length, 2);
  assert(rows.every(row => row.result?.status === 'completed'));
  await assert.rejects(f.start({ resumeId: first.id }), { code: 'SUPERSEDED_EXECUTION' });
  assert.equal((await f.calls()).filter(call => call.method === 'session/prompt').length, 2);
});

test('Claude permissions and same-current controls survive cold continuation', async t => {
  for (const access of ['read-only', 'write']) {
    await t.test(access, async t => {
      const f = await fixture(t, { initialPlan: true, ttlMs: 100 });
      const first = await f.start({ model: 'fixture-a', access, effort: 'low', prompt: 'permissions' });
      assert.equal(first.ok, true, JSON.stringify(first));
      const expected = access === 'read-only'
        ? { read: 'allow', search: 'allow', edit: 'reject', execute: 'reject', fetch: 'reject' }
        : { read: 'allow', search: 'allow', edit: 'allow', execute: 'allow', fetch: 'allow' };
      const result = await f.observe(first);
      assert.equal(result.result?.status, 'completed', JSON.stringify(result));
      assert.deepEqual(JSON.parse(result.report).permissions, expected);
      await sleep(500);
      const second = await f.start({ resumeId: first.id, prompt: 'permissions' });
      assert.equal(second.ok, true, JSON.stringify(second));
      const resumed = JSON.parse((await f.observe(second)).report);
      assert.equal(resumed.mode, access === 'read-only' ? 'plan' : 'acceptEdits');
      assert.equal(resumed.effort, 'low');
      assert.deepEqual(resumed.permissions, expected);
      const calls = await f.calls();
      const prompts = calls.filter(call => call.method === 'session/prompt');
      assert.equal(prompts.length, 2);
      assert.notEqual(prompts[0].pid, prompts[1].pid, 'continuation must use a new adapter process');
      assert(calls.some(call => call.method === 'session/set_config_option' && call.configId === 'mode'));
      assert(calls.some(call => call.method === 'session/set_config_option' && call.configId === 'effort'));
    });
  }
});

test('Claude cancellation settles only the exact execution', async t => {
  const f = await fixture(t);
  const first = await f.start({ prompt: 'delay:5000' });
  assert.equal(first.ok, true, JSON.stringify(first));
  const cancelled = await f.service.cancel({ id: first.id, cwd: f.cwd });
  assert(['requested', 'confirmed'].includes(cancelled.cancellation), JSON.stringify(cancelled));
  assert.equal((await f.observe(first)).result?.status, 'cancelled');
  const second = await f.start({ resumeId: first.id, prompt: 'delay:1500' });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal((await f.service.cancel({ id: first.id, cwd: f.cwd })).cancellation, 'not-needed');
  assert.equal((await f.observe(second)).result?.status, 'completed');
  assert.equal((await f.calls()).filter(call => call.method === 'session/cancel').length, 1);
});

test('Claude advertised default effort overrides a saved level once and survives cold resume', async t => {
  const f = await fixture(t, { ttlMs: 100 });
  const data = join(f.cwd, 'integration');
  await preference(data, 'claude', 'set', 'fixture-b', 'high');
  const saved = await preference(data, 'claude');
  const first = await f.start({ model: saved.model, effort: 'default' });
  assert.equal(first.ok, true, JSON.stringify(first));
  const result = await f.observe(first);
  assert.equal(result.result?.status, 'completed', JSON.stringify(result));
  assert.equal(JSON.parse(result.report).effort, 'default');
  assert.equal((await preference(data, 'claude')).effort, 'high');
  await sleep(500);
  const second = await f.start({ resumeId: first.id, prompt: 'inherit default' });
  assert.equal(second.ok, true, JSON.stringify(second));
  const resumed = await f.observe(second);
  assert.equal(resumed.result?.status, 'completed', JSON.stringify(resumed));
  assert.equal(second.effort, 'default');
  assert.equal(JSON.parse(resumed.report).effort, 'default');
  const prompts = (await f.calls()).filter(call => call.method === 'session/prompt');
  assert.notEqual(prompts[0].pid, prompts[1].pid);
});

test('Claude cold resume miss and uncertain submission never launch a replacement', async t => {
  const f = await fixture(t, { ttlMs: 100 });
  const first = await f.start({ prompt: 'first' });
  assert.equal(first.ok, true, JSON.stringify(first));
  const bound = await f.observe(first);
  await sleep(500);
  await rm(join(f.agentData, `${bound.handle.backendSessionId}.json`));
  const newBeforeResume = (await f.calls()).filter(call => call.method === 'session/new').length;
  const resumed = await f.start({ resumeId: first.id, prompt: 'must not run' });
  assert.equal(resumed.ok, false, JSON.stringify(resumed));
  assert.equal((await f.calls()).filter(call => call.method === 'session/new').length, newBeforeResume);
  assert.equal((await f.calls()).filter(call => call.method === 'session/prompt').length, 1);
  const crashed = await f.start({ prompt: 'crash-after-submit' });
  const observation = await f.observe(crashed);
  assert(observation.observation === 'unknown' || observation.result?.status === 'failed', JSON.stringify(observation));
  assert.equal((await f.calls()).filter(call => call.method === 'session/prompt').length, 2);
});
