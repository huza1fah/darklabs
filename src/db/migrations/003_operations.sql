-- Keep operational metadata private, including from signed-in agency admins.
CREATE TABLE ebay_deletion_receipts (
  event_hash text PRIMARY KEY,
  processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE worker_heartbeat (
  environment text PRIMARY KEY,
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id text,
  agency_id text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('INSERT','UPDATE','DELETE'))
);
CREATE INDEX audit_by_agency ON audit_log (agency_id, occurred_at DESC);
CREATE INDEX audit_by_age ON audit_log (occurred_at);
CREATE INDEX receipts_by_age ON ebay_deletion_receipts (processed_at);
CREATE INDEX session_expiry ON session ("expiresAt");
CREATE INDEX verification_expiry ON verification ("expiresAt");
CREATE INDEX rate_limit_age ON "rateLimit" ("lastRequest");

ALTER TABLE ebay_deletion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE worker_heartbeat ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ebay_deletion_receipts, worker_heartbeat, audit_log, darklabs_migrations
  FROM PUBLIC, darklabs_member, darklabs_worker;

-- Keep the newest outstanding link for a given email and workspace. An
-- accepted invitation remains historical, and never blocks a new invitation.
WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY agency_id, client_id, lower(email)
    ORDER BY created_at DESC, id DESC
  ) AS position
  FROM invitations WHERE accepted_at IS NULL
)
DELETE FROM invitations i USING ranked r WHERE i.id=r.id AND r.position > 1;
CREATE UNIQUE INDEX one_outstanding_invitation
  ON invitations (agency_id, client_id, lower(email)) NULLS NOT DISTINCT
  WHERE accepted_at IS NULL;

-- Membership activation is exclusive to bootstrap and invite acceptance.
-- Keep invitation hashes unreadable by the ordinary dashboard role.
REVOKE INSERT ON memberships FROM darklabs_member;
REVOKE SELECT ON invitations FROM darklabs_member;
GRANT SELECT(id,agency_id,client_id,email,role,expires_at,accepted_at,invited_by,created_at)
  ON invitations TO darklabs_member;
CREATE POLICY invitation_sender ON invitations AS RESTRICTIVE FOR INSERT TO darklabs_member
  WITH CHECK (invited_by = current_setting('darklabs.user_id',true) AND accepted_at IS NULL);
CREATE POLICY note_sender ON notes AS RESTRICTIVE FOR INSERT TO darklabs_member
  WITH CHECK (author_id = current_setting('darklabs.user_id',true));
CREATE POLICY preserve_own_membership ON memberships AS RESTRICTIVE FOR DELETE TO darklabs_member
  USING (user_id <> current_setting('darklabs.user_id',true));
REVOKE UPDATE, DELETE ON notes, reports, tasks, costs FROM darklabs_member;
GRANT UPDATE(title,period_start,period_end,body,published) ON reports TO darklabs_member;
GRANT UPDATE(status,assignee_id) ON tasks TO darklabs_member;
GRANT UPDATE(unit_cost) ON costs TO darklabs_member;
REVOKE UPDATE ON stores FROM darklabs_worker;
GRANT UPDATE(status,progress,last_synced_at) ON stores TO darklabs_worker;
REVOKE INSERT, UPDATE, DELETE ON connections FROM darklabs_worker;
GRANT UPDATE(tokens) ON connections TO darklabs_worker;
REVOKE DELETE ON orders, finance_transactions, sync_history FROM darklabs_worker;

-- Record only opaque internal IDs and operations. Never serialize row payloads
-- into this log. A privileged job without a per-member scope has a NULL actor.
CREATE FUNCTION darklabs.audit_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  changed record;
  agency text;
BEGIN
  IF TG_OP = 'DELETE' THEN changed := OLD; ELSE changed := NEW; END IF;
  IF TG_TABLE_NAME = 'agencies' THEN agency := changed.id;
  ELSE agency := changed.agency_id;
  END IF;
  INSERT INTO public.audit_log(actor_id,agency_id,entity,entity_id,operation)
    VALUES (nullif(current_setting('darklabs.user_id',true),''),agency,TG_TABLE_NAME,changed.id,TG_OP);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION darklabs.audit_change() FROM PUBLIC;
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['agencies','clients','memberships','invitations','reports'] LOOP
    EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change()', relation);
  END LOOP;
END $$;
CREATE TRIGGER audit_store_connection AFTER INSERT OR DELETE ON stores
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();
CREATE TRIGGER audit_store_status AFTER UPDATE OF status ON stores
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION darklabs.audit_change();
