-- Shared notebooks: messages in a bottle, and the notebook two matched people share.
-- The server stores only end-to-end encrypted boxes. It can't read a page.

-- One public key per purpose. The keys differ so that a matched person can't
-- recognise the same key in an anonymous bottle.
CREATE TABLE user_keys (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose    text NOT NULL CHECK (purpose IN ('bottle', 'match')),
    public_key bytea NOT NULL CHECK (octet_length(public_key) = 32),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, purpose)
);

CREATE TABLE notebooks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        text NOT NULL CHECK (kind IN ('bottle', 'match')),
    user_a      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- bottle: who threw it
    user_b      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- bottle: who the tide picked
    match_id    uuid UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
    entry_count int NOT NULL DEFAULT 0, -- a bottle with 0 entries was drawn but not thrown yet
    last_author uuid,
    read_a      int NOT NULL DEFAULT 0,
    read_b      int NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    ended_at    timestamptz,
    CHECK (user_a <> user_b),
    CHECK ((kind = 'match') = (match_id IS NOT NULL))
);
CREATE INDEX notebooks_a ON notebooks (user_a, updated_at DESC);
CREATE INDEX notebooks_b ON notebooks (user_b, updated_at DESC);

CREATE TABLE notebook_entries (
    notebook_id   uuid NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    seq           int NOT NULL,
    client_id     uuid NOT NULL, -- made on the phone, so a retry can't add the same pages twice
    author_id     uuid NOT NULL,
    sender_key    bytea NOT NULL,
    recipient_key bytea NOT NULL,
    box           bytea NOT NULL, -- nonce + ciphertext
    created_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (notebook_id, seq),
    UNIQUE (notebook_id, client_id)
);

-- A report ends the bottle and stops these two from meeting in a bottle again.
CREATE TABLE notebook_reports (
    reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reported_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notebook_id uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (reporter_id, notebook_id)
);
CREATE INDEX notebook_reports_pair ON notebook_reports (reporter_id, reported_id);
