import { createInterface } from 'node:readline';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const directory = process.argv[2];
await mkdir(directory, { recursive: true });
const sessions = new Map();
const running = new Map();
const pending = new Map();
const send = value => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...value })}\n`);
const log = value => appendFile(join(directory, 'calls.ndjson'), `${JSON.stringify(value)}\n`);
const models = ['default', 'fixture-a', 'fixture-b'];
const modelInfo = session => ({ currentModelId: session.model,
  availableModels: models.map(modelId => ({ modelId, name: modelId })) });
const choices = values => values.map(value => ({ value, name: value }));
const configInfo = session => [
  { id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: session.mode,
    options: choices(['default', 'plan', 'acceptEdits']) },
  { id: 'effort', name: 'Effort', category: 'thought_level', type: 'select', currentValue: session.effort,
    options: choices(['default', 'low', 'medium', 'high', 'max']) },
];
const sessionPath = id => join(directory, `${id}.json`);
const save = session => session.prompts.length
  ? writeFile(sessionPath(session.id), JSON.stringify({ id: session.id, model: session.model, prompts: session.prompts }))
  : Promise.resolve();
async function load(id) {
  if (sessions.has(id)) return sessions.get(id);
  // Model/history survive; controls must be restored by acpx on a cold load.
  let saved;
  try { saved = JSON.parse(await readFile(sessionPath(id), 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') throw Object.assign(new Error('Empty Claude fixture session cannot be loaded'), { code: -32602 });
    throw error;
  }
  const session = { ...saved, mode: 'default', effort: 'low' };
  sessions.set(id, session);
  return session;
}
async function permission(sessionId, kind) {
  const id = `permission-${randomUUID()}`;
  const response = new Promise(resolve => pending.set(id, resolve));
  send({ id, method: 'session/request_permission', params: { sessionId,
    toolCall: { toolCallId: id, title: `Fixture ${kind}`, kind, status: 'pending' },
    options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }],
  } });
  const result = await response;
  const decision = result?.outcome?.optionId ?? result?.outcome?.outcome;
  await log({ method: 'permission-result', sessionId, kind, decision });
  return decision;
}
async function request({ id, method, params = {} }) {
  await log({ method, pid: process.pid, sessionId: params.sessionId, configId: params.configId, value: params.value });
  if (method === 'initialize') return { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [],
    agentInfo: { name: 'claude-contract-fixture', version: '1.0.0' } };
  if (method === 'session/new') {
    const session = { id: randomUUID(), model: 'default', mode: process.argv[3] === 'initial-plan' ? 'plan' : 'default', effort: 'low', prompts: [] };
    sessions.set(session.id, session);
    await save(session);
    return { sessionId: session.id, models: modelInfo(session), configOptions: configInfo(session) };
  }
  if (method === 'session/load') {
    const session = await load(params.sessionId);
    return { models: modelInfo(session), configOptions: configInfo(session) };
  }
  if (method === 'session/set_model') {
    if (!models.includes(params.modelId)) throw new Error('Unsupported exact fixture model');
    const session = await load(params.sessionId);
    session.model = params.modelId;
    await save(session);
    return {};
  }
  if (method === 'session/set_config_option') {
    const session = await load(params.sessionId);
    const option = configInfo(session).find(item => item.id === params.configId);
    if (!option?.options.some(item => item.value === params.value)) throw new Error('Unsupported exact fixture control');
    session[params.configId] = params.value;
    return { configOptions: configInfo(session) };
  }
  if (method === 'session/cancel') {
    const active = running.get(params.sessionId);
    if (active) { active.cancelled = true; active.wake(); }
    return {};
  }
  if (method === 'session/close') return {};
  if (method === 'session/prompt') {
    const session = await load(params.sessionId);
    const text = params.prompt.map(item => item.text ?? '').join('');
    session.prompts.push(text);
    await save(session);
    if (text === 'crash-after-submit') process.exit(23);
    const state = { cancelled: false, wake() {} };
    running.set(session.id, state);
    let timer;
    const delay = Number(/^delay:(\d+)/.exec(text)?.[1] ?? 0);
    if (delay) await new Promise(resolve => { state.wake = resolve; timer = setTimeout(resolve, delay); });
    clearTimeout(timer);
    const permissions = {};
    if (text === 'permissions') {
      for (const kind of ['read', 'search', 'edit', 'execute', 'fetch']) permissions[kind] = await permission(session.id, kind);
    }
    const output = JSON.stringify({ turn: session.prompts.length, text, model: session.model, mode: session.mode, effort: session.effort, permissions });
    send({ method: 'session/update', params: { sessionId: session.id,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: output } } } });
    running.delete(session.id);
    return { stopReason: state.cancelled ? 'cancelled' : 'end_turn' };
  }
  if (id !== undefined) throw new Error(`Unsupported fixture method ${method}`);
}
createInterface({ input: process.stdin }).on('line', line => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (!message.method && pending.has(message.id)) {
    pending.get(message.id)(message.result);
    pending.delete(message.id);
    return;
  }
  request(message).then(result => {
    if (message.id !== undefined) send({ id: message.id, result: result ?? {} });
  }, error => {
    if (message.id !== undefined) send({ id: message.id, error: { code: typeof error.code === 'number' ? error.code : -32603, message: error.message } });
  });
});
