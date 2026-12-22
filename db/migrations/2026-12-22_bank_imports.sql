-- Migració 2026-12-22: extractes del banc pendents de revisió
-- («Les meves finances» → «Despesa real del banc»; lib/bankImports.ts).
-- Hi ha moviments (data, concepte sense números de compte, import, categoria)
-- NOMÉS mentre l'Aitor no els ha aprovat. En aprovar-los, l'app desa els totals
-- per mes i categoria a la fitxa del client i esborra la fila.
-- Com aplicar-la: Supabase → projecte factor-otc → SQL Editor → enganxa i Run.
-- Es pot executar més d'una vegada sense perill.

CREATE TABLE IF NOT EXISTS bank_imports (
  user_id       TEXT        PRIMARY KEY,
  uploaded_by   TEXT        NOT NULL CHECK (uploaded_by IN ('client','admin')),
  uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_count    INTEGER     NOT NULL DEFAULT 1,
  transactions  JSONB       NOT NULL DEFAULT '[]'::jsonb
);

-- Només el servidor (service_role) hi pot accedir; la clau pública no.
ALTER TABLE bank_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bank_imports FROM anon, authenticated;
