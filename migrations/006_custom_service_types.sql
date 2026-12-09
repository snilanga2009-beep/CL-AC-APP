-- Migration 006: Custom manually added Service Types for Cleaning & AC (Preventive / Repair)

CREATE TABLE IF NOT EXISTS custom_service_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type TEXT NOT NULL CHECK (job_type IN ('CLEANING', 'AC_PREVENTIVE', 'AC_REPAIR')),
  name TEXT NOT NULL,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (job_type, name)
);

CREATE INDEX IF NOT EXISTS idx_custom_service_types_job_type
  ON custom_service_types(job_type, created_at ASC);
