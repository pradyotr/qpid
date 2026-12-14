-- qpid schema v1. Phone numbers are the only identifier.
-- No raw phone number, name or note text is stored anywhere in this database.
-- Identifiers are stored only as HMAC-SHA256(pepper, "phone:<E.164>").

CREATE TABLE users (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at        timestamptz NOT NULL DEFAULT now(),
    match_window_days int NOT NULL DEFAULT 30 CHECK (match_window_days BETWEEN 7 AND 90)
);

-- Identifiers a user has PROVED they own (phone via OTP). Only these can receive a match.
CREATE TABLE identities (
    id          bigserial PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text NOT NULL DEFAULT 'phone' CHECK (kind IN ('phone')),
    id_hash     bytea NOT NULL,
    key_version smallint NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now(),
    revoked_at  timestamptz
);
CREATE UNIQUE INDEX identities_one_owner ON identities (kind, id_hash) WHERE revoked_at IS NULL;
CREATE INDEX identities_user ON identities (user_id);

CREATE TABLE sessions (
    token_hash   bytea PRIMARY KEY,           -- sha256 of the bearer token
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform     text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE otp_codes (
    phone_hash bytea PRIMARY KEY,
    code_hash  bytea NOT NULL,
    attempts   int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

-- A wish: "I'd like to talk to this person". person_ref is an opaque UUID that
-- means something only on the owner's device. Notes never reach the server.
-- 'expired' is applied lazily (on the owner's next wish write); readers must
-- treat status='active' AND expires_at <= now() as expired too.
-- Expired / withdrawn rows are kept forever on purpose (future features).
CREATE TABLE intents (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_ref   uuid NOT NULL,
    status       text NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active', 'expired', 'matched', 'withdrawn')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    refreshed_at timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    withdrawn_at timestamptz
);
CREATE UNIQUE INDEX intents_one_active_per_person ON intents (owner_id, person_ref) WHERE status = 'active';
CREATE INDEX intents_owner ON intents (owner_id, created_at DESC);

CREATE TABLE intent_targets (
    intent_id   uuid NOT NULL REFERENCES intents(id) ON DELETE CASCADE,
    kind        text NOT NULL DEFAULT 'phone',
    id_hash     bytea NOT NULL,
    key_version smallint NOT NULL,
    PRIMARY KEY (intent_id, id_hash)
);
CREATE INDEX intent_targets_hash ON intent_targets (id_hash) INCLUDE (intent_id);

CREATE TABLE matches (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_lo    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_hi    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    intent_lo  uuid NOT NULL REFERENCES intents(id) ON DELETE CASCADE,
    intent_hi  uuid NOT NULL REFERENCES intents(id) ON DELETE CASCADE,
    matched_at timestamptz NOT NULL DEFAULT now(),
    seen_lo_at timestamptz,
    seen_hi_at timestamptz,
    CHECK (user_lo < user_hi),
    UNIQUE (user_lo, user_hi)
);
CREATE INDEX matches_hi ON matches (user_hi);

-- "Never match me with this number."
CREATE TABLE blocks (
    owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text NOT NULL DEFAULT 'phone',
    id_hash     bytea NOT NULL,
    key_version smallint NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, id_hash)
);
CREATE INDEX blocks_hash ON blocks (id_hash);

CREATE TABLE devices (
    id         bigserial PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform   text NOT NULL CHECK (platform IN ('ios', 'android')),
    push_token text NOT NULL UNIQUE,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_user ON devices (user_id);

-- Transactional outbox: rows are written in the same transaction as the match.
CREATE TABLE outbox (
    id         bigserial PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at    timestamptz,
    attempts   int NOT NULL DEFAULT 0,
    last_error text
);
CREATE INDEX outbox_pending ON outbox (id) WHERE sent_at IS NULL;

CREATE TABLE rate_limits (
    key          text PRIMARY KEY,
    window_start timestamptz NOT NULL,
    count        int NOT NULL
);
