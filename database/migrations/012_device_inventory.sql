-- Fleet Management System — Production Schema (PostgreSQL)
-- Migration 012: Vendor-neutral device inventory and adapter metadata.
--
-- Removes the legacy MeshSat/Teltonika-only device type constraint, makes the
-- hardware model free text, and adds the vendor/protocol/adapter fields used by
-- the Device Inventory workspace.

ALTER TABLE gps_devices
  ADD COLUMN IF NOT EXISTS vendor TEXT,
  ADD COLUMN IF NOT EXISTS brand TEXT,
  ADD COLUMN IF NOT EXISTS protocol TEXT,
  ADD COLUMN IF NOT EXISTS adapter_key TEXT NOT NULL DEFAULT 'generic-http',
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE gps_devices DROP CONSTRAINT IF EXISTS gps_devices_device_type_check;
ALTER TABLE gps_devices ALTER COLUMN device_type SET DEFAULT 'generic';
ALTER TABLE gps_devices ALTER COLUMN device_model SET DEFAULT 'Unknown';

-- Infer adapter metadata for devices created before this migration. Existing
-- vendor values are preserved so a later operator edit is never overwritten.
UPDATE gps_devices
SET
  vendor = CASE
    WHEN device_type = 'teltonika' THEN 'Teltonika'
    WHEN device_type = 'meshsat' THEN 'MeshSat'
    ELSE 'Unknown'
  END,
  brand = CASE
    WHEN device_type = 'teltonika' THEN 'Teltonika'
    WHEN device_type = 'meshsat' THEN 'MeshSat'
    ELSE 'Unknown'
  END,
  protocol = CASE
    WHEN device_type = 'teltonika' THEN 'teltonika-codec12'
    WHEN device_type = 'meshsat' THEN 'meshsat-json'
    ELSE 'http-json'
  END,
  adapter_key = CASE
    WHEN device_type = 'teltonika' THEN 'teltonika-codec12'
    WHEN device_type = 'meshsat' THEN 'meshsat-json'
    ELSE 'generic-http'
  END
WHERE vendor IS NULL OR vendor = '';

CREATE INDEX IF NOT EXISTS idx_gps_devices_adapter ON gps_devices(adapter_key);
CREATE INDEX IF NOT EXISTS idx_gps_devices_vendor ON gps_devices(vendor);
