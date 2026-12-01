-- polyverse — devices and their configs.
--
-- Lives in the SAME Supabase project as anroleroux.co.za (the "website"
-- project) and shares its auth.users. Every table is prefixed `pv_` so it
-- sits apart from the blog's tables in the public schema.
--
--   pv_devices  one row per neoGraph device (per env). Registered by the
--               device itself; owned once a user claims it.
--   pv_configs  saved neoGraph graph files for a device: backups the device
--               reported, and configs a user uploaded or queued for it.
--
-- Private by default: RLS on, NO policies. The publishable key can neither
-- read nor write these tables. Every read and write goes through an edge
-- function running as service role:
--   pv-api     the signed-in user (verifies the user's JWT, scopes to owner_id)
--   pv-device  the device (authenticates with its own device token)
--
-- Unlike the blog's interaction tables, rows here reference an owner
-- (auth.users) or a device, not a browser `sessions` row: users are signed
-- in, and devices are not browsers.
--
-- env: 0 = staging, 1 = production. A device belongs to exactly one env, so
-- the same physical board can be registered once in each.

CREATE TABLE IF NOT EXISTS pv_devices (
  id                 BIGSERIAL    PRIMARY KEY,
  env                SMALLINT     NOT NULL CHECK (env IN (0, 1)),
  board_id           TEXT         NOT NULL,          -- the RP2350's unique board id (hex)
  owner_id           UUID         REFERENCES auth.users(id) ON DELETE SET NULL,  -- NULL = unclaimed
  name               TEXT         NOT NULL DEFAULT '',
  token_hash         TEXT         NOT NULL,          -- salted SHA-256 of the device's secret token
  claim_code_hash    TEXT,                           -- salted SHA-256 of the current claim code
  claim_expires_at   TIMESTAMPTZ,
  firmware           TEXT,                           -- firmware version the device reports
  lan_ip             TEXT,                           -- the device's address on its own LAN
  hostname           TEXT,                           -- its mDNS name, e.g. neograph-a1b2.local
  ip_hash            TEXT,                           -- salted hash of its public IP (for "nearby")
  desired_config_id  BIGINT,                         -- config queued for the device (FK below)
  applied_config_id  BIGINT,                         -- config the device last confirmed applying
  claimed_at         TIMESTAMPTZ,
  first_seen         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  last_seen          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (env, board_id)
);

CREATE INDEX IF NOT EXISTS pv_devices_owner_id_idx ON pv_devices (owner_id);
-- "Nearby": unclaimed devices seen recently from the caller's public IP.
CREATE INDEX IF NOT EXISTS pv_devices_ip_hash_idx  ON pv_devices (env, ip_hash, last_seen DESC)
  WHERE owner_id IS NULL;

CREATE TABLE IF NOT EXISTS pv_configs (
  id          BIGSERIAL    PRIMARY KEY,
  env         SMALLINT     NOT NULL CHECK (env IN (0, 1)),
  device_id   BIGINT       NOT NULL REFERENCES pv_devices(id) ON DELETE CASCADE,
  source      SMALLINT     NOT NULL CHECK (source IN (1, 2)),  -- 1 = user upload, 2 = device backup
  label       TEXT         NOT NULL DEFAULT '',
  config      JSONB        NOT NULL,                           -- a neoGraph graph file
  created_by  UUID         REFERENCES auth.users(id) ON DELETE SET NULL,  -- NULL for device backups
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pv_configs_device_id_idx ON pv_configs (device_id, created_at DESC);

ALTER TABLE pv_devices DROP CONSTRAINT IF EXISTS pv_devices_desired_config_id_fkey;
ALTER TABLE pv_devices ADD CONSTRAINT pv_devices_desired_config_id_fkey
  FOREIGN KEY (desired_config_id) REFERENCES pv_configs(id) ON DELETE SET NULL;
ALTER TABLE pv_devices DROP CONSTRAINT IF EXISTS pv_devices_applied_config_id_fkey;
ALTER TABLE pv_devices ADD CONSTRAINT pv_devices_applied_config_id_fkey
  FOREIGN KEY (applied_config_id) REFERENCES pv_configs(id) ON DELETE SET NULL;

ALTER TABLE pv_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE pv_configs ENABLE ROW LEVEL SECURITY;
