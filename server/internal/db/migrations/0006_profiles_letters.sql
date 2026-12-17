-- Profiles can be found, wished for and reported, and letters sync between browsers.

-- A profile's own id. Apps save this one, because a username can belong to someone else one day.
ALTER TABLE profiles ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE profiles ADD COLUMN picture uuid;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX profiles_search ON profiles USING gin (username gin_trgm_ops, display_name gin_trgm_ops);

-- One picture per person. The id is new for each upload, so browsers may keep a picture forever.
CREATE TABLE pictures (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    jpeg       bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- A wish or a block can point at a profile: kind 'user', and the hash of the account's id.
-- Don't store that hash anywhere next to the account. These tables hold names now, and with
-- the hash beside them a stolen copy would show who wishes for whom.

CREATE TABLE profile_reports (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reported_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason      text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now(),
    closed_at   timestamptz,
    outcome     text
);
CREATE UNIQUE INDEX profile_reports_once ON profile_reports (reporter_id, reported_id) WHERE closed_at IS NULL;

-- Letters, saved names and notebook keys, each one locked in the browser with the vault key.
-- The server sees how many there are, how big, and when they change. Nothing else.
-- rev counts up for each change, so a browser asks for everything after the last one it has.
CREATE TABLE vault_items (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id         uuid NOT NULL,
    rev        bigint NOT NULL,
    box        bytea, -- null: deleted
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, id)
);
CREATE INDEX vault_items_rev ON vault_items (user_id, rev);
ALTER TABLE users ADD COLUMN vault_rev bigint NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN vault_bytes bigint NOT NULL DEFAULT 0;
