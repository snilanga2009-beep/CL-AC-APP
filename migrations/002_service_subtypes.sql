-- 002_service_subtypes.sql
-- Adds specific Service Type (service_subtype) for Cleaning & AC jobs/plans and manual job flag

ALTER TABLE service_plans
  ADD COLUMN IF NOT EXISTS service_subtype VARCHAR(120);

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS service_subtype VARCHAR(120),
  ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_jobs_service_subtype ON jobs (service_subtype);
CREATE INDEX IF NOT EXISTS idx_jobs_is_manual ON jobs (is_manual);

-- Backfill existing seeded records cleanly
UPDATE service_plans
   SET service_subtype = CASE
     WHEN job_type = 'CLEANING' THEN 'Office Cleaning Services'
     ELSE 'AC Preventive Maintenance'
   END
 WHERE service_subtype IS NULL;

UPDATE jobs
   SET service_subtype = CASE
     WHEN job_type = 'CLEANING' AND title ILIKE '%Clinic%' THEN 'Medical Facility Cleaning Services'
     WHEN job_type = 'CLEANING' AND title ILIKE '%Lounge%' THEN 'Commercial Cleaning Services'
     WHEN job_type = 'CLEANING' THEN 'Office Cleaning Services'
     WHEN job_type = 'AC_PREVENTIVE' THEN 'AC Preventive Maintenance'
     ELSE 'AC Breakdown & Repair'
   END,
   is_manual = (plan_id IS NULL)
 WHERE service_subtype IS NULL;
