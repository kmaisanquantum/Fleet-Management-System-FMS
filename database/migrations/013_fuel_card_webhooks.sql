-- Fleet Management System — Migration 013
-- Provider-agnostic fuel-card webhook ingestion.

ALTER TABLE fuel_card_transactions
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS external_id TEXT;

ALTER TABLE fuel_stations
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS external_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fuel_card_txn_external
  ON fuel_card_transactions(provider, external_id)
  WHERE external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fuel_stations_external
  ON fuel_stations(provider, external_id)
  WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS fuel_card_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  external_id TEXT,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processed', 'duplicate', 'failed')),
  request_id TEXT,
  raw_payload TEXT NOT NULL,
  error TEXT,
  transaction_id UUID REFERENCES fuel_card_transactions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fuel_card_webhook_events_provider
  ON fuel_card_webhook_events(provider, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fuel_card_webhook_events_external
  ON fuel_card_webhook_events(provider, external_id)
  WHERE external_id IS NOT NULL;
