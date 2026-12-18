-- ============================================================================
-- SMIAB Nacional — Migración 001: Esquema Satélite print_control_*
-- Referencias: CONSTITUTION.md (P1-P9), ADR-003, ADR-004, ADR-005, ADR-006
-- Reglas:
--   * Cero alteraciones a tablas Core de SAI ni a aplicativos hermanos.
--   * RLS habilitado en todas las tablas satélite (acceso vía service_role / backend).
--   * Idempotente (IF NOT EXISTS / ON CONFLICT DO NOTHING).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.print_control_accessories (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT NOT NULL UNIQUE REFERENCES public.assets(id) ON DELETE CASCADE,
  unit_id BIGINT NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  accessory_type VARCHAR(50) NOT NULL DEFAULT 'PF-1100',
  serial_number VARCHAR(100) NOT NULL,
  partida INTEGER NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVO',
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.print_control_paper_batches (
  id BIGSERIAL PRIMARY KEY,
  unit_id BIGINT NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  supplier_name VARCHAR(150) NOT NULL DEFAULT 'INDUSTRIAS SANDOVAL',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  boxes_received INTEGER NOT NULL CHECK (boxes_received > 0),
  sheets_per_box INTEGER NOT NULL DEFAULT 5000 CHECK (sheets_per_box > 0),
  boxes_remaining INTEGER NOT NULL CHECK (boxes_remaining >= 0),
  receipt_reference VARCHAR(120) NULL,
  notes TEXT NULL,
  created_by_email VARCHAR(255) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.print_control_paper_deliveries (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT NOT NULL REFERENCES public.assets(id) ON DELETE RESTRICT,
  unit_id BIGINT NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  batch_id BIGINT NULL REFERENCES public.print_control_paper_batches(id) ON DELETE SET NULL,
  employee_id BIGINT NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  boxes_delivered INTEGER NOT NULL DEFAULT 1 CHECK (boxes_delivered > 0),
  sheets_per_box INTEGER NOT NULL DEFAULT 5000 CHECK (sheets_per_box > 0),
  sheets_delivered INTEGER NOT NULL CHECK (sheets_delivered > 0),
  counter_at_delivery BIGINT NOT NULL DEFAULT 0 CHECK (counter_at_delivery >= 0),
  device_serial_at_delivery VARCHAR(120) NULL,
  last_counter_observed BIGINT NOT NULL DEFAULT 0 CHECK (last_counter_observed >= 0),
  waste_sheets_reported INTEGER NOT NULL DEFAULT 0 CHECK (waste_sheets_reported >= 0),
  reconciliation_status VARCHAR(40) NOT NULL DEFAULT 'OK'
    CHECK (reconciliation_status IN ('OK', 'REORDER_SOON', 'EARLY_REQUEST_MISMATCH', 'UNTRACKED_SURPLUS')),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  created_by_email VARCHAR(255) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.print_control_dispatch_log (
  id BIGSERIAL PRIMARY KEY,
  unit_id BIGINT NULL REFERENCES public.units(id) ON DELETE SET NULL,
  delivery_id BIGINT NULL REFERENCES public.print_control_paper_deliveries(id) ON DELETE SET NULL,
  dispatch_type VARCHAR(40) NOT NULL CHECK (dispatch_type IN ('APB_2026_PDF', 'SIT_MONTHLY', 'BIWEEKLY_AUDIT')),
  period_key VARCHAR(40) NULL,
  idempotency_key VARCHAR(200) NOT NULL UNIQUE,
  pdf_sha256 VARCHAR(64) NULL,
  to_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject VARCHAR(255) NULL,
  message_id VARCHAR(255) NULL,
  dry_run BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR(30) NOT NULL DEFAULT 'DRY_RUN',
  error_message TEXT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.print_control_job_logs (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  unit_id BIGINT NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  expediente VARCHAR(32) NOT NULL,
  job_timestamp TIMESTAMPTZ NOT NULL,
  job_type VARCHAR(20) NOT NULL DEFAULT 'PRINT',
  pages INTEGER NOT NULL DEFAULT 0 CHECK (pages >= 0),
  copies INTEGER NOT NULL DEFAULT 0 CHECK (copies >= 0),
  document_name VARCHAR(120) NULL,
  source_job_id VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (asset_id, source_job_id)
);

CREATE TABLE IF NOT EXISTS public.print_control_user_counters (
  id BIGSERIAL PRIMARY KEY,
  asset_id BIGINT NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  unit_id BIGINT NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  expediente VARCHAR(32) NOT NULL,
  account_name VARCHAR(150) NULL,
  is_visitor BOOLEAN NOT NULL DEFAULT false,
  total_pages BIGINT NOT NULL DEFAULT 0 CHECK (total_pages >= 0),
  print_pages BIGINT NOT NULL DEFAULT 0 CHECK (print_pages >= 0),
  copy_pages BIGINT NOT NULL DEFAULT 0 CHECK (copy_pages >= 0),
  quota_pages INTEGER NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (asset_id, expediente)
);

CREATE TABLE IF NOT EXISTS public.print_control_audit_alerts (
  id BIGSERIAL PRIMARY KEY,
  unit_id BIGINT NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  asset_id BIGINT NULL REFERENCES public.assets(id) ON DELETE SET NULL,
  delivery_id BIGINT NULL REFERENCES public.print_control_paper_deliveries(id) ON DELETE SET NULL,
  expediente VARCHAR(32) NULL,
  rule_code VARCHAR(16) NOT NULL CHECK (rule_code IN ('AUD-01', 'AUD-02', 'AUD-03', 'AUD-04', 'AUD-05', 'AUD-06', 'AUD-07')),
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('HIGH', 'MEDIUM', 'INFO', 'OPERATIONAL')),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'REVIEWED', 'DISMISSED')),
  summary TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key VARCHAR(200) NOT NULL UNIQUE,
  dispatched_at TIMESTAMPTZ NULL,
  reviewed_by VARCHAR(255) NULL,
  reviewed_at TIMESTAMPTZ NULL,
  resolution_notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indices operativos
CREATE INDEX IF NOT EXISTS idx_pc_accessories_unit ON public.print_control_accessories(unit_id);
CREATE INDEX IF NOT EXISTS idx_pc_batches_unit ON public.print_control_paper_batches(unit_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_pc_deliveries_unit_status ON public.print_control_paper_deliveries(unit_id, status);
CREATE INDEX IF NOT EXISTS idx_pc_deliveries_asset_status ON public.print_control_paper_deliveries(asset_id, status);
CREATE INDEX IF NOT EXISTS idx_pc_dispatch_unit_type ON public.print_control_dispatch_log(unit_id, dispatch_type, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_pc_job_logs_unit_ts ON public.print_control_job_logs(unit_id, job_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_pc_job_logs_expediente ON public.print_control_job_logs(unit_id, expediente, job_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_pc_user_counters_unit ON public.print_control_user_counters(unit_id, expediente);
CREATE INDEX IF NOT EXISTS idx_pc_audit_alerts_unit_status ON public.print_control_audit_alerts(unit_id, status, created_at DESC);

-- Row Level Security (RLS): acceso controlado por backend (service_role)
ALTER TABLE public.print_control_accessories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_control_paper_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_control_paper_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_control_dispatch_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_control_job_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_control_user_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_control_audit_alerts ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'print_control_accessories',
    'print_control_paper_batches',
    'print_control_paper_deliveries',
    'print_control_dispatch_log',
    'print_control_job_logs',
    'print_control_user_counters',
    'print_control_audit_alerts'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'service_role_full_access'
    ) THEN
      EXECUTE format(
        'CREATE POLICY service_role_full_access ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- Semilla idempotente de las 17 bandejas PF-1100 verificadas de Occidente (Jalisco unit_id=4 + Colima unit_id=6)
INSERT INTO public.print_control_accessories (asset_id, unit_id, accessory_type, serial_number, partida, status)
VALUES
  (812, 4, 'PF-1100', 'VFD57H3412', 1, 'ACTIVO'),
  (818, 4, 'PF-1100', 'VFD57H3597', 2, 'ACTIVO'),
  (809, 4, 'PF-1100', 'VFD57H3590', 3, 'ACTIVO'),
  (808, 4, 'PF-1100', 'VFD57H3588', 4, 'ACTIVO'),
  (819, 4, 'PF-1100', 'VFD57H3583', 5, 'ACTIVO'),
  (820, 4, 'PF-1100', 'VFD57H3578', 6, 'ACTIVO'),
  (811, 4, 'PF-1100', 'VFD57H3574', 7, 'ACTIVO'),
  (821, 4, 'PF-1100', 'VFD57H3404', 8, 'ACTIVO'),
  (822, 4, 'PF-1100', 'VFD57H3592', 9, 'ACTIVO'),
  (823, 6, 'PF-1100', 'VFD57H3593', 10, 'ACTIVO'),
  (824, 6, 'PF-1100', 'VFD57H3589', 11, 'ACTIVO'),
  (825, 4, 'PF-1100', 'VFD57H3584', 12, 'ACTIVO'),
  (826, 4, 'PF-1100', 'VFD57H3579', 13, 'ACTIVO'),
  (827, 4, 'PF-1100', 'VFD57H3576', 14, 'ACTIVO'),
  (828, 4, 'PF-1100', 'VFD57H3409', 15, 'ACTIVO'),
  (829, 4, 'PF-1100', 'VFD57H3595', 16, 'ACTIVO'),
  (813, 4, 'PF-1100', 'VFD57H3591', 17, 'ACTIVO')
ON CONFLICT (asset_id) DO NOTHING;
