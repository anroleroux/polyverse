-- polyverse — the config library.
--
-- A user's own shelf of neoGraph graph files, not tied to any one device.
-- Any of their devices can be switched to a library config: pv-api's `push`
-- sets the device's desired_config_id to it, and the device picks it up on
-- its next sync exactly as it does a device's own config.
--
-- A library config is a pv_configs row with source 3, no device_id and an
-- owner_id. It outlives the devices that used it: releasing a device deletes
-- that device's own configs only. Deleting a library config clears it from
-- any device that was waiting for or running it (the desired/applied foreign
-- keys are ON DELETE SET NULL), and deleting the user deletes their library.

ALTER TABLE pv_configs ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE pv_configs ALTER COLUMN device_id DROP NOT NULL;

ALTER TABLE pv_configs DROP CONSTRAINT IF EXISTS pv_configs_source_check;
ALTER TABLE pv_configs ADD CONSTRAINT pv_configs_source_check CHECK (source IN (1, 2, 3));  -- 3 = library

-- A device's config has a device; a library config has an owner instead.
ALTER TABLE pv_configs DROP CONSTRAINT IF EXISTS pv_configs_library_check;
ALTER TABLE pv_configs ADD CONSTRAINT pv_configs_library_check CHECK (
  CASE WHEN source = 3 THEN device_id IS NULL AND owner_id IS NOT NULL
       ELSE device_id IS NOT NULL END
);

CREATE INDEX IF NOT EXISTS pv_configs_library_idx ON pv_configs (owner_id, env, created_at DESC)
  WHERE device_id IS NULL;
