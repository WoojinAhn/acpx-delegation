import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getProfile, resolveControls } from '../plugins/rescue/scripts/lib/providers.mjs';
import { preference } from '../plugins/rescue/scripts/lib/preferences.mjs';

test('default model path is allowed only for providers that support it', () => {
  assert.equal(getProfile({ provider: 'grok', cwd: '/tmp', model: null, effort: null }).sessionOptions.model, undefined);
  assert.throws(() => getProfile({ provider: 'agy', cwd: '/tmp' }), { code: 'MODEL_REQUIRED' });
  assert.throws(() => getProfile({ provider: 'qoder', cwd: '/tmp' }), { code: 'PROVIDER_UNSUPPORTED' });
  const exact = 'literal,model[high]';
  assert.equal(getProfile({ provider: 'agy', cwd: '/tmp', model: exact }).sessionOptions.model, exact);
});

test('requested controls require exact advertised options before any configuration', () => {
  const profile = getProfile({ provider: 'agy', cwd: '/tmp', model: 'gemini-4-argon', access: 'read-only', effort: 'high' });
  const status = { details: { configOptions: [
    { id: 'mode', type: 'select', currentValue: 'default', options: [{ value: 'plan' }] },
    { id: 'thought_level', category: 'thought_level', type: 'select', currentValue: 'medium', options: [{ value: 'medium' }] },
  ] } };
  assert.throws(() => resolveControls(profile, status), { code: 'CONFIG_UNSUPPORTED' });
  status.details.configOptions[1].options.push({ value: 'high' });
  assert.deepEqual(resolveControls(profile, status).map(option => [option.key, option.value]), [['mode', 'plan'], ['thought_level', 'high']]);
});

test('preference reads do not create state and saved model/effort remain provider-scoped', async () => {
  const data = await mkdtemp(join(tmpdir(), 'rescue-preference-'));
  assert.equal((await preference(data, 'agy')).model, null);
  assert.deepEqual(await readdir(data), []);
  await preference(data, 'agy', 'set', 'gemini-4-argon', 'high');
  assert.deepEqual(await preference(data, 'agy'), { ok: true, provider: 'agy', model: 'gemini-4-argon', effort: 'high' });
  assert.equal((await preference(data, 'grok')).model, null);
  await preference(data, 'agy', 'clear');
  assert.equal((await preference(data, 'agy')).model, null);
});

test('Claude uses the installed upstream adapter and exact advertised controls', () => {
  const profile = getProfile({ provider: 'claude', cwd: '/tmp', model: 'exact-model[id]', effort: 'high', access: 'read-only' });
  assert.equal(profile.agent, 'claude');
  assert.deepEqual(profile.argv, ['claude-agent-acp']);
  assert.equal(profile.sessionOptions.model, 'exact-model[id]');
  assert.equal(profile.permissionMode, 'approve-reads');
  assert.equal(profile.freshViaCli, true);
  const status = { details: { configOptions: [
    { id: 'mode', currentValue: 'default', options: [{ value: 'plan' }, { value: 'acceptEdits' }] },
    { id: 'effort', category: 'thought_level', currentValue: 'medium', options: [{ value: 'medium' }, { value: 'high' }] },
  ] } };
  assert.deepEqual(resolveControls(profile, status).map(({ key, value }) => [key, value]), [['mode', 'plan'], ['effort', 'high']]);
  const write = getProfile({ provider: 'claude', cwd: '/tmp' });
  assert.equal(write.permissionMode, 'approve-all');
  assert.equal(resolveControls(write, status)[0].value, 'acceptEdits');
  assert.equal(write.sessionOptions.model, undefined);
  assert.throws(() => resolveControls(getProfile({ provider: 'claude', cwd: '/tmp', effort: 'xhigh' }), status), { code: 'CONFIG_UNSUPPORTED' });
  assert.throws(() => getProfile({ provider: 'claude', cwd: '/tmp', effort: 'automatic' }), { code: 'EFFORT_UNSUPPORTED' });
  const providerDefault = getProfile({ provider: 'claude', cwd: '/tmp', effort: 'default' });
  assert.throws(() => resolveControls(providerDefault, status), { code: 'CONFIG_UNSUPPORTED' });
  status.details.configOptions[1].options.push({ value: 'default' });
  assert.equal(resolveControls(providerDefault, status)[1].value, 'default');
});

test('Claude preferences preserve exact model/effort without changing another provider', async () => {
  const data = await mkdtemp(join(tmpdir(), 'rescue-claude-preference-'));
  await preference(data, 'claude', 'set', 'exact-model[id]', 'max');
  assert.deepEqual(await preference(data, 'claude'), { ok: true, provider: 'claude', model: 'exact-model[id]', effort: 'max' });
  assert.equal((await preference(data, 'devin')).model, null);
  await assert.rejects(preference(data, 'claude', 'set', 'exact-model[id]', 'automatic'));
  assert.equal((await preference(data, 'claude')).effort, 'max');
  await preference(data, 'claude', 'set', 'exact-model[id]', 'default');
  assert.equal((await preference(data, 'claude')).effort, 'default');
  assert.throws(() => getProfile({ provider: 'grok', cwd: '/tmp', effort: 'default' }), { code: 'EFFORT_UNSUPPORTED' });
  await assert.rejects(preference(data, 'devin', 'set', 'model', 'default'));
  await preference(data, 'claude', 'clear');
  assert.equal((await preference(data, 'claude')).model, null);
});
