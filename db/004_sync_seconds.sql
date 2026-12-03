-- polyverse — how often a device syncs.
--
-- A neoGraph device syncs every so many seconds: its own sync period if it
-- has one set, otherwise pv-device's poll_seconds. It says which with every
-- sync, so polyverse can show under the Online pill when to expect the next
-- one (last_seen + sync_seconds). NULL until the device reports it (older
-- firmware); the UI then assumes pv-device's 30 s.

ALTER TABLE pv_devices ADD COLUMN IF NOT EXISTS sync_seconds INTEGER;
