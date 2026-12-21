-- Run as the dedicated database owner. Each statement is bounded and safe to repeat.
-- The application retains its audit log, signed deletion receipts and all business records.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
DELETE FROM public.session WHERE id IN (
  SELECT id FROM public.session WHERE "expiresAt" < now() - interval '1 day'
  ORDER BY "expiresAt" LIMIT 5000 FOR UPDATE SKIP LOCKED
);
DELETE FROM public.verification WHERE id IN (
  SELECT id FROM public.verification WHERE "expiresAt" < now() - interval '1 day'
  ORDER BY "expiresAt" LIMIT 5000 FOR UPDATE SKIP LOCKED
);
DELETE FROM public.oauth_attempts WHERE state_hash IN (
  SELECT state_hash FROM public.oauth_attempts WHERE expires_at < now() - interval '1 day'
  ORDER BY expires_at LIMIT 5000 FOR UPDATE SKIP LOCKED
);
DELETE FROM public."rateLimit" WHERE id IN (
  SELECT id FROM public."rateLimit" WHERE "lastRequest" < extract(epoch FROM (now() - interval '2 days')) * 1000
  ORDER BY "lastRequest" LIMIT 5000 FOR UPDATE SKIP LOCKED
);
DELETE FROM public.invitations WHERE id IN (
  SELECT id FROM public.invitations WHERE accepted_at IS NULL AND expires_at < now() - interval '7 days'
  ORDER BY expires_at LIMIT 5000 FOR UPDATE SKIP LOCKED
);
COMMIT;
