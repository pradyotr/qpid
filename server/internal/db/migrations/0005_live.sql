-- The list of notifications on the website is the outbox itself: one row for each thing that happened.
-- sent_at is about the push, read_at is about the person.
ALTER TABLE outbox ADD COLUMN read_at timestamptz;
UPDATE outbox SET read_at = now();
CREATE INDEX outbox_user ON outbox (user_id, id DESC);

-- A banned account can't sign in.
ALTER TABLE users ADD COLUMN banned_at timestamptz;

-- The server can't read a bottle. The person who reports one may send the key that opens the pages
-- between these two people (and nobody else's). The stored boxes are the proof: a reporter can't change them.
-- The keys are deleted when the report is closed.
ALTER TABLE notebook_reports
    ADD COLUMN id        uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ADD COLUMN reason    text NOT NULL DEFAULT '',
    ADD COLUMN keys      bytea[] NOT NULL DEFAULT '{}',
    ADD COLUMN closed_at timestamptz,
    ADD COLUMN outcome   text;
CREATE INDEX notebook_reports_open ON notebook_reports (created_at) WHERE closed_at IS NULL;
