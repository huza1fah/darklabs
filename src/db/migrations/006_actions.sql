-- One open task per store and rule, across all date filters.
ALTER TABLE tasks ADD COLUMN action_key text CHECK (action_key IS NULL OR internal);
CREATE UNIQUE INDEX tasks_active_action ON tasks (agency_id, client_id, action_key)
  WHERE action_key IS NOT NULL AND status <> 'done';
CREATE TRIGGER audit_costs AFTER INSERT OR UPDATE ON costs
  FOR EACH ROW EXECUTE FUNCTION darklabs.audit_change();

-- Manual demo links and historical invitations do not prove mailbox ownership.
ALTER TABLE invitations ADD COLUMN mailed boolean NOT NULL DEFAULT false;
GRANT SELECT(mailed) ON invitations TO darklabs_member;
