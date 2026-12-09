-- 004_partner_companies.sql
-- Partner Companies & Outsourced Cleaning / AC Jobs Module

-- 1. Partner Companies registry
CREATE TABLE IF NOT EXISTS partner_companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(180) NOT NULL UNIQUE,
  contact_person VARCHAR(160) NOT NULL,
  phone_e164 VARCHAR(24) NOT NULL,
  email VARCHAR(255) NOT NULL,
  supported_service_types TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_companies_status ON partner_companies (status);

-- 2. Extend users for PARTNER_ADMIN role, partner_company_id scoping, working hours & time-off
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_role_check,
  DROP CONSTRAINT IF EXISTS chk_office_or_field_identity;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS partner_company_id UUID REFERENCES partner_companies(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS working_hours JSONB NOT NULL DEFAULT '{"start":"07:00","end":"19:00","days":[0,1,2,3,4,5,6]}'::jsonb,
  ADD COLUMN IF NOT EXISTS time_off_ranges JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE users
  ADD CONSTRAINT users_role_check
    CHECK (role IN ('ADMIN', 'DISPATCHER', 'PARTNER_ADMIN', 'CLEANER', 'TECHNICIAN')),
  ADD CONSTRAINT chk_office_or_field_identity CHECK (
    (role IN ('ADMIN', 'DISPATCHER') AND email IS NOT NULL AND password_hash IS NOT NULL AND partner_company_id IS NULL)
    OR
    (role = 'PARTNER_ADMIN' AND email IS NOT NULL AND password_hash IS NOT NULL AND partner_company_id IS NOT NULL)
    OR
    (role IN ('CLEANER', 'TECHNICIAN') AND phone_e164 IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_users_partner_company_id ON users (partner_company_id);

-- 3. Extend service_plans with default service provider (In-House vs Partner Company)
ALTER TABLE service_plans
  ADD COLUMN IF NOT EXISTS provider_type VARCHAR(16) NOT NULL DEFAULT 'IN_HOUSE'
    CHECK (provider_type IN ('IN_HOUSE', 'PARTNER')),
  ADD COLUMN IF NOT EXISTS partner_company_id UUID REFERENCES partner_companies(id) ON DELETE SET NULL;

ALTER TABLE service_plans
  DROP CONSTRAINT IF EXISTS chk_service_plans_provider;

ALTER TABLE service_plans
  ADD CONSTRAINT chk_service_plans_provider CHECK (
    (provider_type = 'IN_HOUSE' AND partner_company_id IS NULL)
    OR
    (provider_type = 'PARTNER' AND partner_company_id IS NOT NULL)
  );

-- 4. Extend jobs with service provider, PAUSED state, pause duration, and partner-admin completion tracking
ALTER TABLE jobs
  DROP CONSTRAINT IF EXISTS jobs_status_check,
  DROP CONSTRAINT IF EXISTS chk_jobs_provider;

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS provider_type VARCHAR(16) NOT NULL DEFAULT 'IN_HOUSE'
    CHECK (provider_type IN ('IN_HOUSE', 'PARTNER')),
  ADD COLUMN IF NOT EXISTS partner_company_id UUID REFERENCES partner_companies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pause_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS total_paused_seconds INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed_by_role VARCHAR(32),
  ADD COLUMN IF NOT EXISTS no_worker_hours_awarded BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE jobs
  ADD CONSTRAINT jobs_status_check
    CHECK (status IN ('SCHEDULED', 'ASSIGNED', 'ON_THE_WAY', 'IN_PROGRESS', 'PAUSED', 'COMPLETED', 'CANCELLED')),
  ADD CONSTRAINT chk_jobs_provider CHECK (
    (provider_type = 'IN_HOUSE' AND partner_company_id IS NULL)
    OR
    (provider_type = 'PARTNER' AND partner_company_id IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_jobs_partner_company_id ON jobs (partner_company_id);
CREATE INDEX IF NOT EXISTS idx_jobs_provider_type ON jobs (provider_type);

-- 5. Extend live_events with partner_company_id for strict tenant-isolated real-time streaming
ALTER TABLE live_events
  ADD COLUMN IF NOT EXISTS partner_company_id UUID REFERENCES partner_companies(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_live_events_partner_created
  ON live_events (partner_company_id, id);

-- Update pg_notify trigger to include partnerCompanyId in notification payload
CREATE OR REPLACE FUNCTION notify_cls_live_event()
RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify(
    'cls_live_events',
    json_build_object(
      'id', NEW.id,
      'eventType', NEW.event_type,
      'jobId', NEW.job_id,
      'partnerCompanyId', NEW.partner_company_id,
      'createdAt', NEW.created_at
    )::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
