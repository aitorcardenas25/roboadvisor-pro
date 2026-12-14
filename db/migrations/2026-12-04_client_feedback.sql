-- Migració 2026-12-04: opinions dels clients de la beta (botó "Dóna'ns la teva opinió").
-- Com aplicar-la: Supabase → projecte factor-otc → SQL Editor → enganxa i Run.
-- Es pot executar més d'una vegada sense perill.

CREATE TABLE IF NOT EXISTS client_feedback (
  id              TEXT        PRIMARY KEY,
  user_id         TEXT        NOT NULL,
  rating          SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),   -- com d'útil li és
  useful          TEXT        CHECK (char_length(useful)    <= 2000),     -- què li és més útil
  confusing       TEXT        CHECK (char_length(confusing) <= 2000),     -- què no entén o milloraria
  willing_to_pay  TEXT        CHECK (willing_to_pay IN ('no','fins-5','fins-10','mes-10','no-ho-se')),
  page            TEXT,                                                 -- /client/... on era
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_client_feedback_at ON client_feedback (created_at DESC);

-- Només el servidor (service_role) hi pot accedir; la clau pública no.
ALTER TABLE client_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON client_feedback FROM anon, authenticated;
