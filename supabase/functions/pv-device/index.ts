import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// pv-device — the API a neoGraph device (or tools/fake-device.mjs) talks to.
//
// POST JSON { action, env, board_id, token?, firmware?, lan_ip?, hostname?, device_name?, sync_seconds?, ... }
//
//   register  First contact, and recovery. A device may bring its own secret
//             token (64 hex digits: neoGraph firmware derives one from its chip,
//             so it survives a reflash or a wiped flash); otherwise one is issued
//             and returned. While the device is unclaimed, it also gets a short
//             claim code it shows its user.
//   sync      The periodic check-in, authenticated by the device token. Bumps
//             last_seen, records the device's LAN address, stores a backup of
//             its current graph when one is sent, and hands back any config a
//             user queued for it.
//
// The device never sees a user session and never touches a table directly:
// this function runs as service role and is the device's only way in.
// Deployed with JWT verification off (the device has no Supabase JWT).

type Db = ReturnType<typeof createClient>;

const STAGING = 0;
const PRODUCTION = 1;

const CLAIM_TTL_MS   = 60 * 60_000;   // a claim code is good for an hour
const POLL_SECONDS   = 30;            // how often the device should sync
const MAX_BACKUPS    = 50;            // device backups kept per device
const MAX_CONFIG_LEN = 256 * 1024;    // bytes of JSON accepted for one graph file
const GRAPH_FORMAT   = 'neograph-graph';

// No browser origin is trusted here — the caller authenticates with its token,
// never a cookie — so CORS is open (the browser bridge may call it from a LAN
// origin later).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

// ── Hashing, tokens, claim codes ─────────────────────────────────────────────
// Same salt as the blog's functions (IP_HASH_SALT); nothing secret is stored raw.
async function hashValue(value: string): Promise<string> {
  const salt = Deno.env.get('IP_HASH_SALT') ?? '';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value + salt));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// No 0/O, 1/I/L: the code is read off a small screen and typed by hand.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomClaimCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const chars = Array.from(bytes).map(b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return chars.slice(0, 3) + '-' + chars.slice(3);
}

/** What gets hashed: upper case, letters and digits only (so "abc-def" = "ABCDEF"). */
function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function newClaim(): Promise<{ code: string; hash: string; expires: string }> {
  const code = randomClaimCode();
  return {
    code,
    hash: await hashValue('claim:' + normaliseCode(code)),
    expires: new Date(Date.now() + CLAIM_TTL_MS).toISOString(),
  };
}

// ── Rate limiting (the blog's shared rate_limits table, own key space) ───────
// rate_limits is a sliding window of one row per hit, keyed by a hash. The key
// is prefixed so polyverse traffic never eats into the blog's allowance.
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
    return false;                       // fail open: a limiter fault never blocks a device
  }
}

// ── Input ────────────────────────────────────────────────────────────────────
function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null;
}

const BOARD_RE = /^[0-9A-Fa-f]{8,32}$/;
const TOKEN_RE = /^[0-9a-f]{64}$/;      // a token a device brings: 32 bytes as lower-case hex
const IPV4_RE  = /^(\d{1,3}\.){3}\d{1,3}$/;

function envOf(v: unknown): number {
  return v === STAGING ? STAGING : PRODUCTION;
}

/** A neoGraph graph file, or null when `v` is not one. */
function graphFile(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const f = v as Record<string, unknown>;
  if (f.format !== GRAPH_FORMAT || !Number.isInteger(f.version) || !Array.isArray(f.messages)) return null;
  if (JSON.stringify(f).length > MAX_CONFIG_LEN) return null;
  return f;
}

/** The part of a graph file that matters when comparing two backups. */
function graphKey(f: Record<string, unknown>): string {
  return JSON.stringify({ nodes: f.nodes ?? [], messages: f.messages });
}

// ── Handler ──────────────────────────────────────────────────────────────────
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }

  const action  = body.action;
  const env     = envOf(body.env);
  const boardId = typeof body.board_id === 'string' && BOARD_RE.test(body.board_id)
    ? body.board_id.toUpperCase() : null;
  if (!boardId) return json({ error: 'board_id must be 8-32 hex digits' }, 400);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const rawIp  = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const ipHash = await hashValue(rawIp);

  // What the device says about itself, stored on every call.
  const lanIp = str(body.lan_ip, 15);
  const report = {
    firmware: str(body.firmware, 40),
    lan_ip:   lanIp && IPV4_RE.test(lanIp) ? lanIp : null,
    hostname: str(body.hostname, 63),
    device_name: str(body.device_name, 31),
    ip_hash:  ipHash,
    last_seen: new Date().toISOString(),
  };
  // How often it syncs (its own period, else poll_seconds); a sync says, a
  // register may not, so it is only overwritten when sent.
  const syncSeconds = Number(body.sync_seconds);
  if (Number.isInteger(syncSeconds) && syncSeconds >= 1 && syncSeconds <= 65535) {
    (report as Record<string, unknown>).sync_seconds = syncSeconds;
  }

  const { data: device } = await db.from('pv_devices')
    .select('id, owner_id, name, token_hash, claim_expires_at, claim_code_hash, desired_config_id, applied_config_id')
    .eq('env', env).eq('board_id', boardId).maybeSingle();

  const token = typeof body.token === 'string' ? body.token : '';
  const tokenOk = !!device && token !== '' && (await hashValue('device:' + token)) === device.token_hash;

  // ── register ───────────────────────────────────────────────────────────────
  if (action === 'register') {
    if (await rateLimited(db, 'register:' + rawIp, 20, 60_000)) return json({ error: 'slow down' }, 429);

    // The device's own token, if it brought one; only an issued one is returned.
    const ownToken = TOKEN_RE.test(token) ? token : null;

    if (!device) {
      const newToken = ownToken ? undefined : randomToken();
      const claim = await newClaim();
      const { error } = await db.from('pv_devices').insert({
        env, board_id: boardId, ...report,
        token_hash: await hashValue('device:' + (ownToken ?? newToken)),
        claim_code_hash: claim.hash, claim_expires_at: claim.expires,
      });
      if (error) return json({ error: 'could not register' }, 500);
      return json({
        ...(newToken ? { device_token: newToken } : {}), claimed: false,
        claim_code: claim.code, claim_expires_at: claim.expires, poll_seconds: POLL_SECONDS,
      });
    }

    // A claimed device keeps its token; only the device holding it may continue.
    // A device that lost its token (flash wiped) is released in polyverse first.
    if (device.owner_id) {
      if (!tokenOk) return json({ error: 'device is claimed; remove it in polyverse to re-register' }, 409);
      await db.from('pv_devices').update(report).eq('id', device.id);
      return json({ claimed: true, name: device.name, poll_seconds: POLL_SECONDS });
    }

    // Unclaimed: hand out a fresh claim code, and take the token it brought, or issue
    // a fresh one, if its token isn't the stored one.
    const claim = await newClaim();
    const update: Record<string, unknown> = {
      ...report, claim_code_hash: claim.hash, claim_expires_at: claim.expires,
    };
    let newToken: string | undefined;
    if (!tokenOk) {
      if (!ownToken) newToken = randomToken();
      update.token_hash = await hashValue('device:' + (ownToken ?? newToken));
    }
    await db.from('pv_devices').update(update).eq('id', device.id);
    return json({
      ...(newToken ? { device_token: newToken } : {}), claimed: false,
      claim_code: claim.code, claim_expires_at: claim.expires, poll_seconds: POLL_SECONDS,
    });
  }

  // ── sync ───────────────────────────────────────────────────────────────────
  if (action === 'sync') {
    if (!tokenOk) return json({ error: 'unknown device or bad token; register first' }, 401);
    if (await rateLimited(db, 'sync:' + device!.id, 30, 60_000)) return json({ error: 'slow down' }, 429);
    const dev = device!;

    const update: Record<string, unknown> = { ...report };

    // The device confirms which queued config it applied.
    const applied = Number(body.applied_config_id);
    if (Number.isInteger(applied) && applied > 0 && applied === dev.desired_config_id) {
      update.applied_config_id = applied;
      dev.applied_config_id = applied;
    }

    // Unclaimed and its code has lapsed (or was cleared on release): issue a new one.
    let claim: { code: string; expires: string } | undefined;
    if (!dev.owner_id && (!dev.claim_code_hash || !dev.claim_expires_at
        || new Date(dev.claim_expires_at).getTime() < Date.now())) {
      const c = await newClaim();
      update.claim_code_hash = c.hash;
      update.claim_expires_at = c.expires;
      claim = { code: c.code, expires: c.expires };
    }

    await db.from('pv_devices').update(update).eq('id', dev.id);

    // Back up the device's current graph — only for a claimed device, and only
    // when it differs from the last backup it sent.
    let backedUp = false;
    const backup = graphFile(body.backup);
    if (dev.owner_id && backup) {
      const { data: last } = await db.from('pv_configs')
        .select('config').eq('device_id', dev.id).eq('source', 2)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!last || graphKey(last.config) !== graphKey(backup)) {
        await db.from('pv_configs').insert({
          env, device_id: dev.id, source: 2, label: 'Device backup', config: backup,
        });
        backedUp = true;
        // Keep the newest MAX_BACKUPS device backups; never touch user uploads.
        const { data: old } = await db.from('pv_configs')
          .select('id').eq('device_id', dev.id).eq('source', 2)
          .order('created_at', { ascending: false }).range(MAX_BACKUPS, MAX_BACKUPS + 100);
        if (old && old.length) await db.from('pv_configs').delete().in('id', old.map(r => r.id));
      }
    }

    // A config the user queued that the device has not applied yet.
    let config: unknown;
    if (dev.owner_id && dev.desired_config_id && dev.desired_config_id !== dev.applied_config_id) {
      const { data } = await db.from('pv_configs')
        .select('id, config').eq('id', dev.desired_config_id).maybeSingle();
      if (data) config = { id: data.id, data: data.config };
    }

    return json({
      claimed: !!dev.owner_id,
      name: dev.name,
      ...(claim ? { claim_code: claim.code, claim_expires_at: claim.expires } : {}),
      ...(config ? { config } : {}),
      backed_up: backedUp,
      poll_seconds: POLL_SECONDS,
    });
  }

  return json({ error: 'unknown action' }, 400);
});
