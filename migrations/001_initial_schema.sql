-- 001_initial_schema.sql
-- Complete schema for Cleaning and AC Service Scheduling Application (Asia/Colombo)

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Users & Authentication
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE,
  password_hash TEXT,
  mfa_secret_encrypted TEXT,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_last_used_step BIGINT,
  phone_e164 VARCHAR(24) UNIQUE,
  full_name VARCHAR(160) NOT NULL,
  role VARCHAR(24) NOT NULL CHECK (role IN ('ADMIN', 'DISPATCHER', 'CLEANER', 'TECHNICIAN')),
  avatar_color VARCHAR(32) NOT NULL DEFAULT '#4f46e5',
  skills TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_office_or_field_identity CHECK (
    (role IN ('ADMIN', 'DISPATCHER') AND email IS NOT NULL AND password_hash IS NOT NULL)
    OR
    (role IN ('CLEANER', 'TECHNICIAN') AND phone_e164 IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS mfa_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  attempt_count INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164 VARCHAR(24) NOT NULL,
  code_hmac VARCHAR(128) NOT NULL,
  attempt_count INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ,
  delivery_status VARCHAR(24) NOT NULL DEFAULT 'QUEUED' CHECK (delivery_status IN ('QUEUED', 'SENT', 'FAILED')),
  delivery_provider VARCHAR(32),
  delivery_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_created
  ON otp_challenges (phone_e164, created_at DESC);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  auth_method VARCHAR(24) NOT NULL CHECK (auth_method IN ('PASSWORD_MFA', 'SMS_OTP')),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON user_sessions (token_hash);

-- 2. Customers, Sites & AC Equipment
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(180) NOT NULL,
  company_code VARCHAR(32),
  category VARCHAR(48) NOT NULL DEFAULT 'COMMERCIAL',
  contact_email VARCHAR(255),
  contact_phone VARCHAR(32),
  billing_address TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name VARCHAR(180) NOT NULL,
  city VARCHAR(100) NOT NULL DEFAULT 'Colombo',
  address TEXT NOT NULL,
  contact_name VARCHAR(160) NOT NULL,
  contact_phone VARCHAR(32) NOT NULL,
  access_notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sites_customer_id ON sites (customer_id);

CREATE TABLE IF NOT EXISTS ac_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  asset_tag VARCHAR(64) NOT NULL,
  brand VARCHAR(100) NOT NULL DEFAULT 'Daikin',
  model VARCHAR(120) NOT NULL,
  serial_number VARCHAR(120) NOT NULL,
  btu_capacity INT NOT NULL DEFAULT 18000,
  refrigerant_type VARCHAR(32) NOT NULL DEFAULT 'R32',
  installation_location VARCHAR(200) NOT NULL,
  installed_date DATE,
  status VARCHAR(24) NOT NULL DEFAULT 'OPERATIONAL' CHECK (status IN ('OPERATIONAL', 'NEEDS_ATTENTION', 'UNDER_REPAIR', 'DECOMMISSIONED')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ac_units_site_serial UNIQUE (site_id, serial_number)
);

CREATE INDEX IF NOT EXISTS idx_ac_units_site_id ON ac_units (site_id);

-- 3. Recurring Service Plans
CREATE TABLE IF NOT EXISTS service_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  job_type VARCHAR(24) NOT NULL CHECK (job_type IN ('CLEANING', 'AC_PREVENTIVE')),
  scheduling_mode VARCHAR(24) NOT NULL DEFAULT 'FIXED_CALENDAR'
    CHECK (scheduling_mode IN ('FIXED_CALENDAR', 'COMPLETION_BASED')),
  frequency VARCHAR(32) NOT NULL CHECK (
    frequency IN (
      'DAILY',
      'SELECTED_WEEKDAYS',
      'WEEKLY',
      'MONTHLY',
      'QUARTERLY',
      'SEMI_ANNUAL',
      'ANNUAL'
    )
  ),
  weekdays INT[] NOT NULL DEFAULT '{}',
  anchor_day_of_month INT NOT NULL CHECK (anchor_day_of_month BETWEEN 1 AND 31),
  start_date DATE NOT NULL,
  effective_from_date DATE NOT NULL,
  end_date DATE,
  local_start_time VARCHAR(5) NOT NULL,
  duration_minutes INT NOT NULL CHECK (duration_minutes >= 15 AND duration_minutes <= 1440),
  rolling_window_days INT NOT NULL DEFAULT 90 CHECK (rolling_window_days BETWEEN 7 AND 730),
  template_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  default_worker_ids UUID[] NOT NULL DEFAULT '{}',
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'ENDED')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_completion_based_only_ac CHECK (
    scheduling_mode = 'FIXED_CALENDAR' OR job_type = 'AC_PREVENTIVE'
  )
);

CREATE INDEX IF NOT EXISTS idx_service_plans_site_status ON service_plans (site_id, status);

-- 4. Jobs / Visits
CREATE SEQUENCE IF NOT EXISTS job_code_seq START 1001;

CREATE TABLE IF NOT EXISTS jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_code VARCHAR(32) NOT NULL UNIQUE DEFAULT ('JOB-' || nextval('job_code_seq')::text),
  plan_id UUID REFERENCES service_plans(id) ON DELETE SET NULL,
  original_occurrence_date DATE,
  completion_source_job_id UUID REFERENCES jobs(id) ON DELETE SET NULL,
  scheduling_mode_snapshot VARCHAR(24) NOT NULL DEFAULT 'ONE_TIME'
    CHECK (scheduling_mode_snapshot IN ('ONE_TIME', 'FIXED_CALENDAR', 'COMPLETION_BASED')),
  is_exception BOOLEAN NOT NULL DEFAULT FALSE,
  is_skipped BOOLEAN NOT NULL DEFAULT FALSE,
  site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  job_type VARCHAR(24) NOT NULL CHECK (job_type IN ('CLEANING', 'AC_PREVENTIVE', 'AC_REPAIR')),
  title VARCHAR(220) NOT NULL,
  scheduled_start TIMESTAMPTZ NOT NULL,
  scheduled_end TIMESTAMPTZ NOT NULL,
  duration_minutes INT NOT NULL CHECK (duration_minutes >= 15 AND duration_minutes <= 1440),
  status VARCHAR(24) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'ASSIGNED', 'ON_THE_WAY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  cancel_reason TEXT,
  priority VARCHAR(16) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  details_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  worker_notes TEXT NOT NULL DEFAULT '',
  actual_start_at TIMESTAMPTZ,
  actual_end_at TIMESTAMPTZ,
  completed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_job_time_order CHECK (scheduled_end > scheduled_start),
  CONSTRAINT chk_cancel_reason_present CHECK (
    status <> 'CANCELLED' OR (cancel_reason IS NOT NULL AND length(btrim(cancel_reason)) > 0)
  ),
  -- Prevent duplicate recurring visits for a plan + original occurrence across retries, edits, and concurrent workers
  CONSTRAINT uq_jobs_plan_original_occurrence UNIQUE (plan_id, original_occurrence_date),
  -- Prevent duplicate follow-up visit creation from the same completed visit in completion-based mode
  CONSTRAINT uq_jobs_plan_completion_source UNIQUE (plan_id, completion_source_job_id)
);

-- Enforce strictly ONE active/next open visit per plan in completion-based mode
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_completion_visit_per_plan
  ON jobs (plan_id)
  WHERE plan_id IS NOT NULL
    AND scheduling_mode_snapshot = 'COMPLETION_BASED'
    AND status NOT IN ('COMPLETED', 'CANCELLED');

CREATE INDEX IF NOT EXISTS idx_jobs_scheduled_start ON jobs (scheduled_start);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status);
CREATE INDEX IF NOT EXISTS idx_jobs_site_id ON jobs (site_id);
CREATE INDEX IF NOT EXISTS idx_jobs_plan_id ON jobs (plan_id);

-- 5. Job Assignments with Server/DB-Enforced Non-Overlapping GiST Exclusion Constraint
CREATE TABLE IF NOT EXISTS job_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_start TIMESTAMPTZ NOT NULL,
  scheduled_end TIMESTAMPTZ NOT NULL,
  is_active_slot BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_job_assignment_worker UNIQUE (job_id, user_id),
  CONSTRAINT excl_worker_no_overlapping_jobs
    EXCLUDE USING gist (
      user_id WITH =,
      tstzrange(scheduled_start, scheduled_end, '[)') WITH &&
    )
    WHERE (is_active_slot = TRUE)
);

CREATE INDEX IF NOT EXISTS idx_job_assignments_user_start
  ON job_assignments (user_id, scheduled_start);

-- Trigger to keep job_assignments window & active slot synchronized whenever a job is rescheduled or cancelled
CREATE OR REPLACE FUNCTION sync_job_assignments_schedule()
RETURNS TRIGGER AS $$
BEGIN
  IF (
    NEW.scheduled_start IS DISTINCT FROM OLD.scheduled_start OR
    NEW.scheduled_end IS DISTINCT FROM OLD.scheduled_end OR
    NEW.status IS DISTINCT FROM OLD.status
  ) THEN
    UPDATE job_assignments
       SET scheduled_start = NEW.scheduled_start,
           scheduled_end   = NEW.scheduled_end,
           is_active_slot  = (NEW.status <> 'CANCELLED')
     WHERE job_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_job_assignments_schedule ON jobs;
CREATE TRIGGER trg_sync_job_assignments_schedule
AFTER UPDATE OF scheduled_start, scheduled_end, status ON jobs
FOR EACH ROW
EXECUTE FUNCTION sync_job_assignments_schedule();

-- 6. Per-Job AC Unit Service & Repair Records
CREATE TABLE IF NOT EXISTS job_ac_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  ac_unit_id UUID NOT NULL REFERENCES ac_units(id) ON DELETE CASCADE,
  service_checks JSONB NOT NULL DEFAULT '[]'::jsonb,
  diagnosis TEXT NOT NULL DEFAULT '',
  work_performed TEXT NOT NULL DEFAULT '',
  parts_used JSONB NOT NULL DEFAULT '[]'::jsonb,
  condition_status VARCHAR(24) NOT NULL DEFAULT 'GOOD'
    CHECK (condition_status IN ('GOOD', 'NEEDS_FOLLOWUP', 'REPAIRED', 'FAULTY')),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_job_ac_unit UNIQUE (job_id, ac_unit_id)
);

CREATE INDEX IF NOT EXISTS idx_job_ac_units_ac_unit_id ON job_ac_units (ac_unit_id);

-- 7. Audit History
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name VARCHAR(160) NOT NULL DEFAULT 'System',
  actor_role VARCHAR(32) NOT NULL DEFAULT 'SYSTEM',
  entity_type VARCHAR(48) NOT NULL,
  entity_id VARCHAR(128) NOT NULL,
  action VARCHAR(64) NOT NULL,
  from_status VARCHAR(32),
  to_status VARCHAR(32),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);

-- 8. Live Events for SSE & Reconnect Recovery
CREATE TABLE IF NOT EXISTS live_events (
  id BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  job_id UUID REFERENCES jobs(id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_events_created_at ON live_events (created_at DESC);

CREATE OR REPLACE FUNCTION notify_cls_live_event()
RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify(
    'cls_live_events',
    json_build_object(
      'id', NEW.id,
      'eventType', NEW.event_type,
      'jobId', NEW.job_id,
      'createdAt', NEW.created_at
    )::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_cls_live_event ON live_events;
CREATE TRIGGER trg_notify_cls_live_event
AFTER INSERT ON live_events
FOR EACH ROW
EXECUTE FUNCTION notify_cls_live_event();

-- 9. PostgreSQL-Backed Background Worker Queue
CREATE TABLE IF NOT EXISTS background_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_type VARCHAR(64) NOT NULL,
  dedupe_key VARCHAR(200) UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  locked_by VARCHAR(120),
  last_error TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_background_tasks_poll
  ON background_tasks (status, run_after)
  WHERE status = 'PENDING';
