-- Accounts without a phone number. A user is one of:
--   guest:    no profile and no phone. Bottles only.
--   profile:  has a row in profiles.
--   verified: has a verified phone number (a verified email comes later).
-- The limits of each level are in internal/account.

-- Public, unlike everything else here: people choose to show this so that others can find them.
CREATE TABLE profiles (
    user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    username     text NOT NULL UNIQUE CHECK (username = lower(username)),
    display_name text NOT NULL,
    bio          text NOT NULL DEFAULT '',
    -- everyone: in search. link: only for someone who types the exact username. hidden: nobody.
    visibility   text NOT NULL DEFAULT 'everyone' CHECK (visibility IN ('everyone', 'link', 'hidden')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- The password never reaches the server. The browser runs Argon2id(password, salt) and splits
-- the result: one half signs in (auth_hash is its keyed hash), the other half opens vault_by_password.
-- The vault key encrypts the letters. The server holds it only in boxes that it can't open.
CREATE TABLE credentials (
    user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    salt              bytea NOT NULL CHECK (octet_length(salt) = 16),
    auth_hash         bytea NOT NULL,
    recovery_hash     bytea NOT NULL,
    key_version       smallint NOT NULL,
    vault_by_password bytea NOT NULL,
    vault_by_recovery bytea NOT NULL,
    updated_at        timestamptz NOT NULL DEFAULT now()
);

-- When they said that they are 18 or older. Null for phone accounts made before this existed.
ALTER TABLE users ADD COLUMN adult_at timestamptz;

-- users.match_window_days is no longer read: the level sets the window. It stays so that a rollback works.
