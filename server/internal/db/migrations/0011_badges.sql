-- Badges that appear next to a profile. Only /admin gives or takes them.
--   crown:   given by hand. Any number of open bottles, photos in bottles, and wishes that don't expire.
--   captain: for people who left a tip. Only the badge.
CREATE TABLE badges (
    user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge    text NOT NULL CHECK (badge IN ('crown', 'captain')),
    given_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, badge)
);
