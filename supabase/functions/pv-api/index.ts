import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// pv-api — the polyverse web app's API, for a signed-in user.
//
// POST JSON { action, env, ... } with the user's access token as the bearer.
// Every action is scoped to devices the caller owns (pv_devices.owner_id).
//
//   devices                          the caller's devices
//   nearby                           unclaimed devices seen lately from the caller's public IP
//   claim          code, name?       claim a device by the code it shows (no name: the device's own)
//   rename         device_id, name
//   release        device_id         remove a device from the account (deletes its configs)
//   configs        device_id         a device's saved configs, newest first (no bodies)
//   config         config_id         one config (a device's or the library's), with its graph file
//   upload         device_id, label, config   save a graph file as a new config for a device
//   push           device_id, config_id       queue a config (the device's own or a library
//                                             one) for the device's next sync
//   rename_config  config_id, label
//   update_config  config_id, config, resend?   change a library config's or an upload's
//                                             graph (the editor's Save); resend: the devices
//                                             running it get it again on their next sync
//   delete_config  config_id
//   library                          the caller's library configs, newest first (no bodies)
//   library_add    label, config     save a graph file to the library
//                  | config_id, label?   or copy one of the caller's configs into it
//
// Runs as service role; the tables have RLS on and no policies. Deployed with
// JWT verification off so the CORS preflight passes — the token is verified
// here instead, with auth.getUser().

type Db = ReturnType<typeof createClient>;

const STAGING = 0;
const PRODUCTION = 1;

const NEARBY_WINDOW_MS = 15 * 60_000;   // "nearby" = seen from your IP in the last 15 minutes
const MAX_CONFIG_LEN   = 256 * 1024;
const MAX_LIBRARY      = 200;           // library configs per user
const LIBRARY          = 3;             // pv_configs.source for a library config
const GRAPH_FORMAT     = 'neograph-graph';

// polyverse is served from anroleroux.co.za/polyverse for both builds, so the
// origin cannot tell staging from production — env comes from the build stamp
// (DB_ENV) in the request body. Add new hostnames here (and redeploy) before
// moving polyverse to its own domain.
const ALLOWED_ORIGINS = [
  'https://anroleroux.co.za',
  'https://www.anroleroux.co.za',
  'https://staging.anroleroux.co.za',
  'https://anroleroux.github.io',
];

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
    'Vary': 'Origin',
  };
}

async function hashValue(value: string): Promise<string> {
  const salt = Deno.env.get('IP_HASH_SALT') ?? '';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value + salt));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function rateLimited(db: Db, key: string, max: number, windowMs: number): Promise<boolean> {
  try {
    const keyHash = await hashValue('pv:' + key);
    const since = new Date(Date.now() - windowMs).toISOString();
    const { count } = await db.from('rate_limits')
      .select('*', { count: 'exact', head: true })
      .eq('ip_hash', keyHash).gte('created_at', since);
    if ((count ?? 0) >= max) return true;
    await db.from('rate_limits').insert({ ip_hash: keyHash });
    return false;
  } catch {
    return false;
  }
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function id(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** The graph file in `v`, or an error message when it is not one. */
function graphFile(v: unknown): Record<string, unknown> | string {
  const f = v as Record<string, unknown> | null;
  if (!f || typeof f !== 'object' || f.format !== GRAPH_FORMAT || !Array.isArray(f.messages)) {
    return 'that is not a neoGraph graph file';
  }
  if (JSON.stringify(f).length > MAX_CONFIG_LEN) return 'that graph file is too large';
  return f;
}

/** A short summary of a graph file, for lists. */
function summary(config: Record<string, unknown>) {
  return {
    nodes: Array.isArray(config.nodes) ? config.nodes.length : 0,
    messages: Array.isArray(config.messages) ? config.messages.length : 0,
  };
}

const DEVICE_COLS = 'id, board_id, name, device_name, firmware, lan_ip, hostname, sync_seconds, desired_config_id, applied_config_id, claimed_at, first_seen, last_seen';

Deno.serve(async (req: Request): Promise<Response> => {
  const CORS = corsFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...CORS, 'Content-Type': 'application/json' },
  });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // ── Who is calling ─────────────────────────────────────────────────────────
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const { data: auth } = await db.auth.getUser(jwt);
  const user = auth?.user;
  if (!user) return json({ error: 'sign in first' }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const env = body.env === STAGING ? STAGING : PRODUCTION;
  const action = body.action;

  if (await rateLimited(db, 'api:' + user.id, 120, 60_000)) return json({ error: 'slow down' }, 429);

  /** The caller's device by id, or null. */
  async function ownDevice(deviceId: unknown) {
    const did = id(deviceId);
    if (!did) return null;
    const { data } = await db.from('pv_devices').select(DEVICE_COLS)
      .eq('id', did).eq('env', env).eq('owner_id', user!.id).maybeSingle();
    return data;
  }

  /** The caller's config by id (in their library, or through their device), or null. */
  async function ownConfig(configId: unknown) {
    const cid = id(configId);
    if (!cid) return null;
    const { data } = await db.from('pv_configs')
      .select('id, device_id, owner_id, source, label, config, created_at')
      .eq('id', cid).eq('env', env).maybeSingle();
    if (!data) return null;
    if (data.device_id === null) return data.owner_id === user!.id ? data : null;
    return (await ownDevice(data.device_id)) ? data : null;
  }

  const listed = (c: { id: number; source: number; label: string; config: Record<string, unknown>; created_at: string }) =>
    ({ id: c.id, source: c.source, label: c.label, created_at: c.created_at, ...summary(c.config) });

  switch (action) {
    case 'devices': {
      const { data } = await db.from('pv_devices').select(DEVICE_COLS)
        .eq('env', env).eq('owner_id', user.id).order('claimed_at', { ascending: true });
      return json({ devices: data ?? [] });
    }

    case 'nearby': {
      const rawIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
      const since = new Date(Date.now() - NEARBY_WINDOW_MS).toISOString();
      const { data } = await db.from('pv_devices')
        .select('id, board_id, device_name, firmware, last_seen')
        .eq('env', env).is('owner_id', null)
        .eq('ip_hash', await hashValue(rawIp)).gte('last_seen', since)
        .order('last_seen', { ascending: false }).limit(20);
      return json({ devices: data ?? [] });
    }

    case 'claim': {
      // The code is the proof of possession; cap guesses per user.
      if (await rateLimited(db, 'claim:' + user.id, 10, 10 * 60_000)) {
        return json({ error: 'too many attempts, try again in a few minutes' }, 429);
      }
      const code = normaliseCode(str(body.code, 20));
      if (code.length !== 6) return json({ error: 'a claim code is 6 letters and digits' }, 400);
      const { data: matches } = await db.from('pv_devices').select('id, board_id, device_name')
        .eq('env', env).is('owner_id', null)
        .eq('claim_code_hash', await hashValue('claim:' + code))
        .gt('claim_expires_at', new Date().toISOString()).limit(2);
      if (!matches || matches.length !== 1) return json({ error: 'no device is showing that code' }, 404);
      // No name given: the one the device calls itself, else from its board id.
      const name = str(body.name, 60) || matches[0].device_name || 'neoGraph ' + matches[0].board_id.slice(-4);
      await db.from('pv_devices').update({
        owner_id: user.id, name, claimed_at: new Date().toISOString(),
        claim_code_hash: null, claim_expires_at: null,
      }).eq('id', matches[0].id);
      return json({ device: await ownDevice(matches[0].id) });
    }

    case 'rename': {
      const dev = await ownDevice(body.device_id);
      if (!dev) return json({ error: 'no such device' }, 404);
      const name = str(body.name, 60);
      if (!name) return json({ error: 'a name is required' }, 400);
      await db.from('pv_devices').update({ name }).eq('id', dev.id);
      return json({ device: { ...dev, name } });
    }

    case 'release': {
      const dev = await ownDevice(body.device_id);
      if (!dev) return json({ error: 'no such device' }, 404);
      await db.from('pv_devices').update({
        owner_id: null, name: '', claimed_at: null,
        desired_config_id: null, applied_config_id: null,
        claim_code_hash: null, claim_expires_at: null,   // the device gets a new code on its next sync
      }).eq('id', dev.id);
      await db.from('pv_configs').delete().eq('device_id', dev.id);
      return json({ ok: true });
    }

    case 'configs': {
      const dev = await ownDevice(body.device_id);
      if (!dev) return json({ error: 'no such device' }, 404);
      const { data } = await db.from('pv_configs')
        .select('id, source, label, config, created_at')
        .eq('device_id', dev.id).order('created_at', { ascending: false }).limit(100);
      return json({
        configs: (data ?? []).map(listed),
      });
    }

    case 'config': {
      const c = await ownConfig(body.config_id);
      if (!c) return json({ error: 'no such config' }, 404);
      return json({ config: { id: c.id, device_id: c.device_id, source: c.source, label: c.label, created_at: c.created_at, data: c.config } });
    }

    case 'upload': {
      const dev = await ownDevice(body.device_id);
      if (!dev) return json({ error: 'no such device' }, 404);
      const f = graphFile(body.config);
      if (typeof f === 'string') return json({ error: f }, 400);
      const { data, error } = await db.from('pv_configs').insert({
        env, device_id: dev.id, source: 1, label: str(body.label, 80) || 'Uploaded config',
        config: f, created_by: user.id,
      }).select('id, source, label, config, created_at').single();
      if (error || !data) return json({ error: 'could not save' }, 500);
      return json({ config: listed(data) });
    }

    case 'push': {
      const dev = await ownDevice(body.device_id);
      const c = await ownConfig(body.config_id);
      if (!dev || !c || (c.device_id !== null && c.device_id !== dev.id)) return json({ error: 'no such config for that device' }, 404);
      await db.from('pv_devices').update({ desired_config_id: c.id }).eq('id', dev.id);
      return json({ device: { ...dev, desired_config_id: c.id } });
    }

    case 'rename_config': {
      const c = await ownConfig(body.config_id);
      if (!c) return json({ error: 'no such config' }, 404);
      const label = str(body.label, 80);
      if (!label) return json({ error: 'a name is required' }, 400);
      await db.from('pv_configs').update({ label }).eq('id', c.id);
      return json({ config: listed({ ...c, label }) });
    }

    case 'update_config': {
      // A library config or an upload changes in place. A device's backups are its
      // history, so an edited one is saved as a new upload instead.
      const c = await ownConfig(body.config_id);
      if (!c) return json({ error: 'no such config' }, 404);
      if (c.source === 2) return json({ error: 'a device backup is kept as it is; save it as a new config' }, 400);
      const f = graphFile(body.config);
      if (typeof f === 'string') return json({ error: f }, 400);
      const { error } = await db.from('pv_configs').update({ config: f }).eq('id', c.id);
      if (error) return json({ error: 'could not save' }, 500);
      // A device still waiting for it fetches the new graph anyway; one running it
      // has it again once its applied config is cleared.
      let resent = 0;
      if (body.resend === true) {
        const { data } = await db.from('pv_devices').update({ applied_config_id: null })
          .eq('env', env).eq('owner_id', user.id)
          .eq('desired_config_id', c.id).eq('applied_config_id', c.id).select('id');
        resent = data?.length ?? 0;
      }
      return json({ config: listed({ ...c, config: f }), resent });
    }

    case 'library': {
      const { data } = await db.from('pv_configs')
        .select('id, source, label, config, created_at')
        .eq('env', env).eq('owner_id', user.id).is('device_id', null)
        .order('created_at', { ascending: false }).limit(MAX_LIBRARY);
      return json({ configs: (data ?? []).map(listed) });
    }

    case 'library_add': {
      // A file, or a copy of one of the caller's configs (a backup worth keeping).
      let f: Record<string, unknown> | string;
      let label = str(body.label, 80);
      if (body.config_id !== undefined) {
        const c = await ownConfig(body.config_id);
        if (!c) return json({ error: 'no such config' }, 404);
        f = c.config;
        label = label || c.label;
      } else {
        f = graphFile(body.config);
        if (typeof f === 'string') return json({ error: f }, 400);
      }
      const { count } = await db.from('pv_configs').select('*', { count: 'exact', head: true })
        .eq('env', env).eq('owner_id', user.id).is('device_id', null);
      if ((count ?? 0) >= MAX_LIBRARY) return json({ error: 'your library is full; delete a config first' }, 400);
      const { data, error } = await db.from('pv_configs').insert({
        env, device_id: null, owner_id: user.id, source: LIBRARY,
        label: label || 'Library config', config: f, created_by: user.id,
      }).select('id, source, label, config, created_at').single();
      if (error || !data) return json({ error: 'could not save' }, 500);
      return json({ config: listed(data) });
    }

    case 'delete_config': {
      const c = await ownConfig(body.config_id);
      if (!c) return json({ error: 'no such config' }, 404);
      await db.from('pv_configs').delete().eq('id', c.id);
      return json({ ok: true });
    }
  }

  return json({ error: 'unknown action' }, 400);
});
