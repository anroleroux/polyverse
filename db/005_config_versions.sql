-- polyverse — config versions.
--
-- A config keeps its history as numbered versions instead of piling up copies.
-- pv_configs holds each config's latest graph (config), its number (version),
-- its digest and when it last changed (updated_at); pv_config_versions holds
-- every version, the latest included, up to pv-device/pv-api's MAX_VERSIONS
-- (the oldest go first).
--
-- What adds a version: saving a config in polyverse's editor, restoring an old
-- version, and a device's save. A device sends its graph with the name of its
-- config (neoGraph's FIELD_DEVICE_CONFIG_NAME); pv-device files it under that
-- name among the device's configs: a version of the config with that name, if
-- the graph changed, else a new config (source 2: from the device).
--
-- A digest is the SHA-256, in hex, of the graph's messages, each trimmed, in
-- lower case with single spaces, joined by newlines: the same graph has the same
-- digest whatever its name, nodes list or save time. pv-device, pv-api and the
-- offline build all compute it so.
--
-- origin: who made the version — 1 polyverse (an upload, the editor, a
-- restore), 2 the device.

ALTER TABLE pv_configs ADD COLUMN IF NOT EXISTS version    INTEGER NOT NULL DEFAULT 1;
ALTER TABLE pv_configs ADD COLUMN IF NOT EXISTS digest     TEXT;
ALTER TABLE pv_configs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

UPDATE pv_configs c SET digest = (
  SELECT encode(sha256(convert_to(coalesce(string_agg(
           lower(regexp_replace(btrim(m, E' \t\n\r'), '\s+', ' ', 'g')), E'\n' ORDER BY n), ''), 'UTF8')), 'hex')
  FROM jsonb_array_elements_text(
         CASE WHEN jsonb_typeof(c.config -> 'messages') = 'array' THEN c.config -> 'messages' ELSE '[]'::jsonb END
       ) WITH ORDINALITY AS t(m, n)
) WHERE digest IS NULL;
UPDATE pv_configs SET updated_at = created_at WHERE updated_at IS NULL;
ALTER TABLE pv_configs ALTER COLUMN updated_at SET DEFAULT NOW();
ALTER TABLE pv_configs ALTER COLUMN updated_at SET NOT NULL;

CREATE TABLE IF NOT EXISTS pv_config_versions (
  id          BIGSERIAL    PRIMARY KEY,
  config_id   BIGINT       NOT NULL REFERENCES pv_configs(id) ON DELETE CASCADE,
  version     INTEGER      NOT NULL,
  config      JSONB        NOT NULL,          -- the graph file, as pv_configs.config
  digest      TEXT         NOT NULL,
  origin      SMALLINT     NOT NULL CHECK (origin IN (1, 2)),  -- 1 polyverse, 2 the device
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (config_id, version)
);

-- Every config so far is its own version 1.
INSERT INTO pv_config_versions (config_id, version, config, digest, origin, created_at)
SELECT id, version, config, digest, CASE WHEN source = 2 THEN 2 ELSE 1 END, created_at
FROM pv_configs c
WHERE NOT EXISTS (SELECT 1 FROM pv_config_versions v WHERE v.config_id = c.id);

-- A device's configs by name, newest first: how pv-device finds the one a save belongs to.
CREATE INDEX IF NOT EXISTS pv_configs_device_label_idx ON pv_configs (device_id, label, updated_at DESC)
  WHERE device_id IS NOT NULL;

ALTER TABLE pv_config_versions ENABLE ROW LEVEL SECURITY;
