-- polyverse — the name a device calls itself.
--
-- A neoGraph device has a short name of its own (its settings' device name,
-- four characters made from its board id until someone changes it; later
-- also its access point's SSID). It reports it with every pv-device call so
-- "On your network" can show the name the user sees on the device, and a
-- claim without a name takes it. NULL until the device reports one (older
-- firmware, fake devices without --device-name).

ALTER TABLE pv_devices ADD COLUMN IF NOT EXISTS device_name TEXT;
