package account

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	_ "image/png" // people may upload a PNG
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/pradyotr/qpid/server/internal/hashing"
)

var (
	ErrProfileGone = errors.New("that profile isn't here any more")
	ErrBadPicture  = errors.New("that picture can't be used")
	ErrBadReason   = errors.New("a reason has up to 500 characters")
)

var uuidRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Hashes returns everything that a wish or a block for this user can point at: the hashes
// of their verified phone numbers, and the hash of the account itself.
func Hashes(ctx context.Context, db DB, keys *hashing.Keyring, userID string) ([][]byte, error) {
	rows, err := db.Query(ctx, "SELECT id_hash FROM identities WHERE user_id = $1 AND revoked_at IS NULL", userID)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[[]byte])
	return append(out, keys.User(userID)), err
}

// Blocked tells if either of two people blocked the other.
func Blocked(ctx context.Context, db DB, keys *hashing.Keyring, a, b string) (bool, error) {
	ha, err := Hashes(ctx, db, keys, a)
	if err != nil {
		return false, err
	}
	hb, err := Hashes(ctx, db, keys, b)
	if err != nil {
		return false, err
	}
	var yes bool
	err = db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM blocks
		WHERE (owner_id = $1 AND id_hash = ANY($4)) OR (owner_id = $2 AND id_hash = ANY($3)))`, a, b, ha, hb).Scan(&yes)
	return yes, err
}

// Find returns the account behind a profile id. It works for hidden profiles too: someone who
// saved a profile before it was hidden must not notice.
func Find(ctx context.Context, db DB, profileID string) (string, error) {
	if !uuidRe.MatchString(profileID) {
		return "", ErrProfileGone
	}
	var userID string
	err := db.QueryRow(ctx, "SELECT user_id::text FROM profiles WHERE id = $1", profileID).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrProfileGone
	}
	return userID, err
}

// Found is a profile in the search results.
type Found struct {
	ID          string   `json:"id"`
	Username    string   `json:"username"`
	DisplayName string   `json:"display_name"`
	Bio         string   `json:"bio"`
	Picture     *string  `json:"picture"`
	Badges      []string `json:"badges"`
	userID      string
}

const maxFound = 20

// Search finds profiles by name. "link" profiles appear only for the exact username, hidden ones
// never. People who blocked each other don't find each other.
func Search(ctx context.Context, db DB, keys *hashing.Keyring, me, q string) ([]Found, error) {
	q = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(q), "@"))
	if n := utf8.RuneCountInString(q); n < 2 || n > maxDisplayName || !utf8.ValidString(q) {
		return []Found{}, nil
	}
	like := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	rows, err := db.Query(ctx, `
		SELECT p.id::text, p.username, p.display_name, p.bio, p.picture::text, p.user_id::text, `+badgesSQL+`
		FROM profiles p JOIN users u ON u.id = p.user_id
		WHERE p.user_id <> $1 AND u.banned_at IS NULL AND (
			(p.visibility = 'everyone' AND (p.username ILIKE '%' || $3 || '%' OR p.display_name ILIKE '%' || $3 || '%'))
			OR (p.visibility = 'link' AND p.username = $2))
		ORDER BY p.username = $2 DESC, p.username ILIKE $3 || '%' OR p.display_name ILIKE $3 || '%' DESC, length(p.username), p.username
		LIMIT $4`, me, q, like, maxFound+10)
	if err != nil {
		return nil, err
	}
	return unblocked(ctx, db, keys, me, rows, maxFound)
}

// Look returns the profiles with these ids as they are now, for people who saved them. Hidden ones are
// included, because hiding must not show. The ones that are gone, banned or blocked are left out.
func Look(ctx context.Context, db DB, keys *hashing.Keyring, me string, ids []string) ([]Found, error) {
	if len(ids) > 200 {
		ids = ids[:200]
	}
	rows, err := db.Query(ctx, `
		SELECT p.id::text, p.username, p.display_name, p.bio, p.picture::text, p.user_id::text, `+badgesSQL+`
		FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.id::text = ANY($1) AND u.banned_at IS NULL`, ids)
	if err != nil {
		return nil, err
	}
	return unblocked(ctx, db, keys, me, rows, len(ids))
}

func unblocked(ctx context.Context, db DB, keys *hashing.Keyring, me string, rows pgx.Rows, max int) ([]Found, error) {
	all, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Found, error) {
		var f Found
		err := r.Scan(&f.ID, &f.Username, &f.DisplayName, &f.Bio, &f.Picture, &f.userID, &f.Badges)
		return f, err
	})
	if err != nil {
		return nil, err
	}
	out := []Found{}
	for _, f := range all {
		if len(out) == max {
			break
		}
		no, err := Blocked(ctx, db, keys, me, f.userID)
		if err != nil {
			return nil, err
		}
		if !no {
			out = append(out, f)
		}
	}
	return out, nil
}

// maxSide bounds a picture. The browser sends 512 x 512.
const maxSide = 1024

// SetPicture saves a profile picture. Encoding it again removes the location and everything else
// that a photo file can carry.
func SetPicture(ctx context.Context, db DB, userID string, file []byte) error {
	c, _, err := image.DecodeConfig(bytes.NewReader(file))
	if err != nil || c.Width < 16 || c.Height < 16 || c.Width > maxSide || c.Height > maxSide {
		return ErrBadPicture
	}
	img, _, err := image.Decode(bytes.NewReader(file))
	if err != nil {
		return ErrBadPicture
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, img, &jpeg.Options{Quality: 85}); err != nil {
		return err
	}
	var ok bool
	err = db.QueryRow(ctx, `
		WITH who AS (SELECT user_id FROM profiles WHERE user_id = $1),
		pic AS (INSERT INTO pictures (user_id, jpeg) SELECT user_id, $2 FROM who
			ON CONFLICT (user_id) DO UPDATE SET id = gen_random_uuid(), jpeg = EXCLUDED.jpeg, created_at = now()
			RETURNING id)
		UPDATE profiles SET picture = (SELECT id FROM pic) WHERE user_id = $1 RETURNING true`, userID, out.Bytes()).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNoProfile
	}
	return err
}

// RemovePicture deletes it.
func RemovePicture(ctx context.Context, db DB, userID string) error {
	if _, err := db.Exec(ctx, "UPDATE profiles SET picture = NULL WHERE user_id = $1", userID); err != nil {
		return err
	}
	_, err := db.Exec(ctx, "DELETE FROM pictures WHERE user_id = $1", userID)
	return err
}

// Picture returns the JPEG with this id.
func Picture(ctx context.Context, db DB, id string) ([]byte, error) {
	if !uuidRe.MatchString(id) {
		return nil, ErrProfileGone
	}
	var b []byte
	err := db.QueryRow(ctx, "SELECT jpeg FROM pictures WHERE id = $1", id).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrProfileGone
	}
	return b, err
}

// Report tells the moderators about a profile. A second report by the same person changes nothing.
func Report(ctx context.Context, db DB, me, profileID, reason string) error {
	reason, ok := cleanText(reason, 500)
	if !ok {
		return ErrBadReason
	}
	other, err := Find(ctx, db, profileID)
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, "INSERT INTO profile_reports (reporter_id, reported_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
		me, other, reason)
	return err
}
