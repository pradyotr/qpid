-- A wish now stays until its writer takes it back (account.Forever). The wishes that are out now stay too.
-- Wishes that already ended are left as they are: their writers were told that they drifted away.
UPDATE intents SET expires_at = now() + interval '36500 days'
WHERE status = 'active' AND expires_at > now();
