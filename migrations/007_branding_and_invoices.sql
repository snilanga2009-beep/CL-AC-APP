-- 007_branding_and_invoices.sql
-- Adds customizable business branding (front name, app name, logo, admin login background, invoice contact details)
-- and job_invoices table for Completed Jobs & Invoice PDF / WhatsApp sharing

ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS business_name VARCHAR(160) NOT NULL DEFAULT 'Ceylon Spark & Cool',
  ADD COLUMN IF NOT EXISTS app_name VARCHAR(160) NOT NULL DEFAULT 'CLS Field',
  ADD COLUMN IF NOT EXISTS tagline VARCHAR(240) NOT NULL DEFAULT 'Cleaning & AC Operations Platform · Asia/Colombo (UTC+05:30)',
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS admin_login_bg_url TEXT,
  ADD COLUMN IF NOT EXISTS business_phone VARCHAR(40) NOT NULL DEFAULT '+94 11 234 5678',
  ADD COLUMN IF NOT EXISTS business_email VARCHAR(160) NOT NULL DEFAULT 'billing@ceylonspark.lk',
  ADD COLUMN IF NOT EXISTS business_address TEXT NOT NULL DEFAULT 'Colombo, Sri Lanka',
  ADD COLUMN IF NOT EXISTS invoice_currency VARCHAR(16) NOT NULL DEFAULT 'LKR';

CREATE TABLE IF NOT EXISTS job_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL UNIQUE REFERENCES jobs(id) ON DELETE CASCADE,
  invoice_number VARCHAR(40) NOT NULL UNIQUE,
  currency VARCHAR(16) NOT NULL DEFAULT 'LKR',
  line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('UNPAID', 'PAID', 'PARTIAL')),
  notes TEXT NOT NULL DEFAULT '',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_invoices_job_id ON job_invoices (job_id);
CREATE INDEX IF NOT EXISTS idx_job_invoices_payment_status ON job_invoices (payment_status);
