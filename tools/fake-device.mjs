#!/usr/bin/env node
// fake-device.mjs — a pretend neoGraph device that speaks the real pv-device API.
//
// It does what the firmware does: register, show its claim code, sync every
// poll_seconds, send its graph with its config's name (polyverse files it as a
// version of that config), apply any config queued for it, and take a new name
// for its config (config_name). Use it to
// exercise polyverse end to end before any firmware exists.
//
//   node tools/fake-device.mjs --url https://<ref>.supabase.co --key <publishable key> [options]
//
// Options:
//   --env 0|1        staging (0, default) or production (1)
//   --board <hex>    board id, 8-32 hex digits (default: random, remembered by --name)
//   --name <name>    a label for this fake device's state file (default "fake")
//   --ip <a.b.c.d>   LAN address to report (default 192.168.1.<random>)
//   --device-name <n> the name it calls itself (default: four characters from its board id)
//   --once           register and sync once, then exit
//
// The device's secret token and current graph are kept in
// .fake-devices/<name>.json (git-ignored), so restarting resumes the same device.
// SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are read from the environment too.
//
// No dependencies: Node 18+ (global fetch).

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const args = parseArgs(process.argv.slice(2));
const url  = args.url  || process.env.SUPABASE_URL;
const key  = args.key  || process.env.SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error('usage: node tools/fake-device.mjs --url <supabase url> --key <publishable key> [--env 0] [--name fake] [--once]');
  process.exit(1);
}

const env   = args.env === '1' ? 1 : 0;
const name  = (args.name || 'fake').replace(/[^\w-]/g, '');
const file  = `.fake-devices/${name}-env${env}.json`;
const state = load();

state.board_id ||= args.board || randomBytes(8).toString('hex').toUpperCase();
state.lan_ip   ||= args.ip || `192.168.1.${20 + Math.floor(Math.random() * 200)}`;
state.graph    ||= starterGraph();
save();

const identity = () => ({
  env,
  board_id: state.board_id,
  token: state.token,
  firmware: '0.9.2-fake',
  lan_ip: state.lan_ip,
  hostname: `neograph-${state.board_id.slice(-4).toLowerCase()}.local`,
  device_name: args['device-name'] || state.board_id.slice(-4),
  sync_seconds: 30,
});

async function call(action, extra = {}) {
  const res = await fetch(`${url}/functions/v1/pv-device`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, apikey: key },
    body: JSON.stringify({ action, ...identity(), ...extra }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${action}: ${res.status} ${body.error || ''}`);
  return body;
}

function showClaim(r) {
  if (!r.claim_code) return;
  console.log('');
  console.log(`  ┌──────────────────────────────┐`);
  console.log(`  │  claim code:  ${r.claim_code.padEnd(15)}│`);
  console.log(`  └──────────────────────────────┘`);
  console.log(`  enter it in polyverse → Add device (valid until ${new Date(r.claim_expires_at).toLocaleTimeString()})`);
  console.log('');
}

async function register() {
  const r = await call('register');
  if (r.device_token) { state.token = r.device_token; save(); }
  console.log(`[${time()}] registered board ${state.board_id} (${r.claimed ? `claimed as "${r.name}"` : 'unclaimed'})`);
  showClaim(r);
  return r;
}

async function sync() {
  const r = await call('sync', {
    backup: state.graph,
    ...(state.applied_config_id ? { applied_config_id: state.applied_config_id } : {}),
  });
  const notes = [r.claimed ? `claimed as "${r.name}"` : 'unclaimed'];
  if (r.backed_up) notes.push(`"${state.graph.name || 'Untitled'}" saved in polyverse`);
  console.log(`[${time()}] sync ok — ${notes.join(', ')}`);
  showClaim(r);

  if (r.config) {
    // "Apply" it: the new graph becomes this device's graph, and the next
    // sync both confirms it and backs it up.
    state.graph = { ...r.config.data, saved: new Date().toISOString() };
    state.applied_config_id = r.config.id;
    save();
    console.log(`[${time()}] applied config #${r.config.id} (${(r.config.data.nodes || []).length} nodes) — confirming`);
    return sync();
  }
  if (r.config_name && r.config_name !== state.graph.name) {
    state.graph = { ...state.graph, name: r.config_name };
    save();
    console.log(`[${time()}] its config is now called "${r.config_name}"`);
  }
  return r;
}

async function main() {
  console.log(`fake neoGraph device "${name}" — env ${env === 0 ? 'staging' : 'production'}, ${url}`);
  let r;
  try {
    r = await register();
  } catch (e) {
    console.error(String(e.message || e));
    process.exit(1);
  }
  for (;;) {
    try {
      r = await sync();
    } catch (e) {
      console.error(`[${time()}] ${e.message}`);
      if (/401/.test(e.message)) { await register().catch(() => {}); }
    }
    if (args.once) return;
    await new Promise(res => setTimeout(res, ((r && r.poll_seconds) || 30) * 1000));
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────
function starterGraph() {
  return {
    format: 'neograph-graph', version: 1, name: 'Starter', saved: new Date().toISOString(),
    nodes: [{ id: 1, type: 'gpi', label: 'Button' }, { id: 2, type: 'led', label: 'Onboard LED' }],
    messages: ['0A 00 0E', '31 00 00 01 02 03 05', '20 01 00 02 03 00 01 00'],
  };
}

function load() {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; }
}

function save() {
  if (!existsSync('.fake-devices')) mkdirSync('.fake-devices');
  writeFileSync(file, JSON.stringify(state, null, 2));
}

function time() { return new Date().toLocaleTimeString(); }

function parseArgs(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    if (k === 'once') out.once = true;
    else out[k] = list[++i];
  }
  return out;
}

main();
