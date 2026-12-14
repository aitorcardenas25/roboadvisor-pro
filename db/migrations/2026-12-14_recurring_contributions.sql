-- Migració 2026-12-14: aportacions periòdiques dels clients (lib/recurringContributions.ts).
-- Com aplicar-la: Supabase → projecte factor-otc → SQL Editor → enganxa i Run.
-- Es pot executar més d'una vegada sense perill.

-- Pla: el client compra cada mes (o cada trimestre) un import fix d'un fons.
CREATE TABLE IF NOT EXISTS client_recurring_plans (
  id            TEXT        PRIMARY KEY,
  portfolio_id  TEXT        NOT NULL REFERENCES client_portfolios(id) ON DELETE CASCADE,
  isin          TEXT        NOT NULL,
  asset_name    TEXT,
  amount        NUMERIC     NOT NULL CHECK (amount > 0),
  frequency     TEXT        NOT NULL CHECK (frequency IN ('monthly','quarterly')),
  day           SMALLINT    NOT NULL CHECK (day BETWEEN 1 AND 28),
  months        SMALLINT[]  NOT NULL DEFAULT '{}',
  start_date    DATE        NOT NULL,
  end_date      DATE,
  active        BOOLEAN     NOT NULL DEFAULT TRUE,
  broker        TEXT        NOT NULL DEFAULT '',
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_recurring_plans_portfolio ON client_recurring_plans (portfolio_id);

-- Compres ja fetes: una per pla i període (aaaa-mm). La clau evita duplicats.
CREATE TABLE IF NOT EXISTS client_recurring_runs (
  plan_id     TEXT        NOT NULL REFERENCES client_recurring_plans(id) ON DELETE CASCADE,
  period      TEXT        NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  tx_id       TEXT,
  nav_date    DATE        NOT NULL,
  nav         NUMERIC     NOT NULL,
  units       NUMERIC     NOT NULL,
  amount      NUMERIC     NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (plan_id, period)
);

-- Només el servidor (service_role) hi pot accedir; la clau pública no.
ALTER TABLE client_recurring_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_recurring_runs  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON client_recurring_plans FROM anon, authenticated;
REVOKE ALL ON client_recurring_runs  FROM anon, authenticated;

-- Per recuperar una execució interrompuda: posició afectada i quantitat abans de la compra.
ALTER TABLE client_recurring_runs ADD COLUMN IF NOT EXISTS holding_id TEXT;
ALTER TABLE client_recurring_runs ADD COLUMN IF NOT EXISTS qty_before NUMERIC;

-- Bloqueig senzill entre processos (cron i botó de l'admin no fan compres alhora).
CREATE TABLE IF NOT EXISTS app_locks (
  name        TEXT        PRIMARY KEY,
  token       TEXT        NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL
);
ALTER TABLE app_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_locks FROM anon, authenticated;
