-- Older completed tasks have no reliable completion date. Never backdate them.
ALTER TABLE tasks ADD COLUMN completed_at timestamptz;
CREATE FUNCTION darklabs.record_completion() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status <> 'done' THEN NEW.completed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status <> 'done' THEN NEW.completed_at := clock_timestamp();
  ELSE NEW.completed_at := OLD.completed_at;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION darklabs.record_completion() FROM PUBLIC;
CREATE TRIGGER task_completion BEFORE INSERT OR UPDATE OF status ON tasks
  FOR EACH ROW EXECUTE FUNCTION darklabs.record_completion();

-- No pre-existing clients are enrolled. Recipient IDs refer to specific grants,
-- so revoking and later replacing a membership does not restore an opt-in.
CREATE TABLE report_schedules (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  frequency text NOT NULL CHECK (frequency IN ('off','weekly','monthly')),
  recipient_ids text[] NOT NULL DEFAULT '{}',
  next_run_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
  UNIQUE (agency_id,client_id),
  FOREIGN KEY (agency_id,client_id) REFERENCES clients(agency_id,id) ON DELETE CASCADE,
  CHECK (CASE WHEN frequency='off' THEN next_run_at IS NULL AND cardinality(recipient_ids)=0
              ELSE next_run_at IS NOT NULL AND cardinality(recipient_ids) BETWEEN 1 AND 25 END)
);
CREATE INDEX report_schedules_due ON report_schedules(next_run_at) WHERE next_run_at IS NOT NULL;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OF frequency,recipient_ids ON report_schedules
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();

-- The outbox stores delivery history, never recipient addresses or report bodies.
CREATE TABLE report_deliveries (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  frequency text NOT NULL CHECK (frequency IN ('weekly','monthly')),
  membership_id text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','sending','sent','retry','failed','cancelled','unknown')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  retry_at timestamptz,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id,client_id) REFERENCES report_schedules(agency_id,client_id) ON DELETE CASCADE,
  UNIQUE (agency_id,client_id,frequency,period_start,membership_id)
);
CREATE INDEX report_deliveries_due ON report_deliveries(retry_at,created_at)
  WHERE status IN ('queued','retry','sending');
CREATE INDEX report_deliveries_history ON report_deliveries(agency_id,client_id,created_at DESC);

ALTER TABLE report_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON report_schedules,report_deliveries FROM PUBLIC, darklabs_worker, darklabs_member;
GRANT SELECT ON report_schedules,report_deliveries TO darklabs_member;
GRANT INSERT (agency_id,client_id,frequency,recipient_ids,next_run_at,updated_by),
      UPDATE (frequency,recipient_ids,next_run_at,updated_at,updated_by)
  ON report_schedules TO darklabs_member;
CREATE POLICY schedule_admin ON report_schedules FOR ALL TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')))
  WITH CHECK (agency_id IN (SELECT darklabs.agencies('admin'))
    AND updated_by = current_setting('darklabs.user_id',true));
CREATE POLICY delivery_admin ON report_deliveries FOR SELECT TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('admin')));
