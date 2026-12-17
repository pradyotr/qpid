-- Which network a session came from, as a keyed hash of the address. It is kept for 30 days, and
-- only used when someone is banned: then no new guest can come from that network for a day.
ALTER TABLE sessions ADD COLUMN net_hash bytea;
ALTER TABLE sessions ADD COLUMN net_at timestamptz;
CREATE INDEX sessions_net ON sessions (net_at) WHERE net_hash IS NOT NULL;

CREATE TABLE banned_nets (
    net_hash bytea NOT NULL,
    user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- so that unbanning opens the network again
    until    timestamptz NOT NULL,
    PRIMARY KEY (net_hash, user_id)
);

-- A verified email. The address itself is not stored, only its keyed hash, so that one address
-- can't verify many profiles.
CREATE TABLE emails (
    user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email_hash  bytea NOT NULL UNIQUE,
    key_version smallint NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE email_codes (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email_hash bytea NOT NULL,
    code_hash  bytea NOT NULL,
    attempts   int NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL
);
