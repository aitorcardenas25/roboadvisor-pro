-- Migració 2026-12-15: sol·licituds de revisió del portal del client
-- (botó «Demanar revisió» a la cartera; lib/reviewRequests.ts).
-- Com aplicar-la: Supabase → projecte factor-otc → SQL Editor → enganxa i Run.
-- Es pot executar més d'una vegada sense perill.

CREATE TABLE IF NOT EXISTS review_requests (
  id              TEXT        PRIMARY KEY,
  user_id         TEXT        NOT NULL,
  scope           TEXT        NOT NULL CHECK (scope IN ('cartera','fons')),
  isin            TEXT        CHECK (char_length(isin) <= 20),
  fund_name       TEXT        CHECK (char_length(fund_name) <= 300),
  preferred_date  DATE        NOT NULL,
  slot            TEXT        NOT NULL CHECK (slot IN ('mati','tarda','vespre')),
  contact_mode    TEXT        NOT NULL CHECK (contact_mode IN ('presencial','videotrucada','telefon')),
  message         TEXT        CHECK (char_length(message) <= 1000),
  status          TEXT        NOT NULL DEFAULT 'nova' CHECK (status IN ('nova','contactat','feta','cancellada')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((scope = 'fons') = (isin IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_review_requests_user ON review_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_review_requests_at   ON review_requests (created_at DESC);

-- Només el servidor (service_role) hi pot accedir; la clau pública no.
ALTER TABLE review_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON review_requests FROM anon, authenticated;
