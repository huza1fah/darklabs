-- A null field means eBay did not supply it. Empty specifics are distinct from
-- a missing feed, and SKU is only unique inside a store.
ALTER TABLE listings
  ADD COLUMN description text,
  ADD COLUMN aspects jsonb CHECK (jsonb_typeof(aspects) = 'object'),
  ADD COLUMN condition text,
  ADD UNIQUE (agency_id,client_id,store_id,id);
GRANT UPDATE(title,description) ON listings TO darklabs_worker;

-- One current proposal per inventory item. Replacing the copy explicitly
-- invalidates approval. Never attach a draft to a deleted/recreated SKU.
CREATE TABLE listing_drafts (
  id text PRIMARY KEY,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  source_hash text NOT NULL CHECK (source_hash ~ '^[a-f0-9]{64}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 80),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 4000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','published')),
  version integer NOT NULL DEFAULT 1,
  reviewed_by text,
  reviewed_at timestamptz,
  feedback text CHECK (length(feedback) BETWEEN 1 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agency_id,client_id,store_id,id)
    REFERENCES listings(agency_id,client_id,store_id,id) ON DELETE CASCADE,
  CHECK ((status = 'rejected') = (feedback IS NOT NULL))
);
CREATE INDEX listing_review_queue ON listing_drafts(store_id,status);
ALTER TABLE listing_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON listing_drafts FROM PUBLIC, darklabs_member, darklabs_worker;
GRANT SELECT, INSERT(id,agency_id,client_id,store_id,source_hash,title,description),
  UPDATE(source_hash,title,description,status,feedback) ON listing_drafts TO darklabs_member;
CREATE POLICY listing_staff ON listing_drafts FOR ALL TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('staff')));
CREATE POLICY listing_client_read ON listing_drafts FOR SELECT TO darklabs_member
  USING (status <> 'draft' AND client_id IN (SELECT darklabs.clients('owner')));
CREATE POLICY listing_client_review ON listing_drafts FOR UPDATE TO darklabs_member
  USING (status = 'pending' AND client_id IN (SELECT darklabs.clients('owner')))
  WITH CHECK (status IN ('approved','rejected') AND client_id IN (SELECT darklabs.clients('owner')));

-- RLS alone cannot check OLD against NEW. Enforce immutable copy during
-- review, verified owner decisions and one publication per approved revision.
CREATE FUNCTION darklabs.listing_transition()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  staff boolean := NEW.client_id IN (SELECT darklabs.clients('staff'));
  owner_role boolean := NEW.client_id IN (SELECT darklabs.clients('owner'));
BEGIN
  IF NEW.status = 'draft' AND staff THEN
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
  ELSIF (NEW.source_hash, NEW.title, NEW.description)
      IS DISTINCT FROM (OLD.source_hash, OLD.title, OLD.description) THEN
    RAISE insufficient_privilege;
  ELSIF OLD.status = 'pending' AND NEW.status IN ('approved','rejected') AND owner_role THEN
    NEW.reviewed_by := current_setting('darklabs.user_id');
    NEW.reviewed_at := now();
  ELSIF NOT (staff AND ((OLD.status = 'draft' AND NEW.status = 'pending')
                     OR (OLD.status = 'approved' AND NEW.status = 'published'))) THEN
    RAISE insufficient_privilege;
  END IF;
  NEW.updated_at := now();
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION darklabs.listing_transition() FROM PUBLIC;
CREATE TRIGGER listing_transition BEFORE UPDATE ON listing_drafts
  FOR EACH ROW EXECUTE FUNCTION darklabs.listing_transition();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON listing_drafts
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();

-- Bound explicit AI requests across server instances without storing prompts.
CREATE TABLE listing_generation_limits (
  agency_id text PRIMARY KEY REFERENCES agencies(id) ON DELETE CASCADE,
  since timestamptz NOT NULL DEFAULT now(),
  requests integer NOT NULL DEFAULT 1 CHECK (requests BETWEEN 1 AND 60)
);
ALTER TABLE listing_generation_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON listing_generation_limits FROM PUBLIC, darklabs_member, darklabs_worker;
GRANT SELECT, INSERT(agency_id), UPDATE(since, requests) ON listing_generation_limits TO darklabs_member;
CREATE POLICY listing_limit_staff ON listing_generation_limits FOR ALL TO darklabs_member
  USING (agency_id IN (SELECT darklabs.agencies('staff')));
