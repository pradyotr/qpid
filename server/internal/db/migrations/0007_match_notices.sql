-- A match notification now points at its match, so that opening the match also reads the notification.
UPDATE outbox o SET ref = m.id::text,
    read_at = coalesce(o.read_at, CASE WHEN o.user_id = m.user_lo THEN m.seen_lo_at ELSE m.seen_hi_at END)
FROM matches m
WHERE o.kind = 'match' AND o.ref IS NULL AND o.created_at = m.matched_at AND o.user_id IN (m.user_lo, m.user_hi);
