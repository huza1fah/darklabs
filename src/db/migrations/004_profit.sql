-- Keep staff entries independent of eBay's order import and reconciliation.
-- A missing row means unrecorded. A row of zeroes is an explicit confirmation.
CREATE TABLE order_expenses (
  id text PRIMARY KEY,
  agency_id text NOT NULL,
  client_id text NOT NULL,
  store_id text NOT NULL,
  shipping integer NOT NULL CHECK (shipping >= 0),
  packaging integer NOT NULL CHECK (packaging >= 0),
  advertising integer NOT NULL CHECK (advertising >= 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  FOREIGN KEY (agency_id,client_id,store_id,id)
    REFERENCES orders (agency_id,client_id,store_id,id) ON DELETE CASCADE
);
CREATE INDEX expenses_by_store ON order_expenses (store_id,client_id);
ALTER TABLE order_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON order_expenses FROM PUBLIC, darklabs_member, darklabs_worker;
GRANT SELECT ON order_expenses TO darklabs_member;
GRANT INSERT(id,agency_id,client_id,store_id,shipping,packaging,advertising),
      UPDATE(shipping,packaging,advertising) ON order_expenses TO darklabs_member;
CREATE POLICY read_expenses ON order_expenses FOR SELECT TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('data')));
CREATE POLICY add_expenses ON order_expenses FOR INSERT TO darklabs_member
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')));
CREATE POLICY edit_expenses ON order_expenses FOR UPDATE TO darklabs_member
  USING (client_id IN (SELECT darklabs.clients('staff')))
  WITH CHECK (client_id IN (SELECT darklabs.clients('staff')));

CREATE FUNCTION darklabs.advance_expense_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION darklabs.advance_expense_version() FROM PUBLIC;
CREATE TRIGGER advance_version BEFORE UPDATE ON order_expenses
  FOR EACH ROW EXECUTE FUNCTION darklabs.advance_expense_version();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON order_expenses
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();
