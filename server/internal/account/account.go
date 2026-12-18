// Package account holds public profiles, and what each kind of user may do.
package account

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Level is how much an account has proved about itself.
type Level string

const (
	Guest    Level = "guest"    // bottles only
	Profile  Level = "profile"  // has a username and a password
	Verified Level = "verified" // has also proved a phone number or an email
)

// Limits are what a level may do with wishes.
type Limits struct {
	WishCap    int // wishes active at once
	WindowDays int // how long a wish lasts
}

// Limits returns the limits of a level.
func (l Level) Limits() Limits {
	switch l {
	case Verified:
		return Limits{WishCap: 3, WindowDays: 30}
	case Profile:
		return Limits{WishCap: 1, WindowDays: 7}
	default:
		return Limits{}
	}
}

// Badges, shown next to a profile. Only /admin gives them.
const (
	Crown   = "crown"   // given by hand: see LimitsOf, notebook.Service and the bottle photos
	Captain = "captain" // left a tip: only the badge
)

// Forever is the wish window of a crown, in days: about 100 years.
const Forever = 36500

// Badges returns a user's badges, crown first. Never nil.
func Badges(ctx context.Context, db DB, userID string) ([]string, error) {
	rows, err := db.Query(ctx, "SELECT badge FROM badges WHERE user_id = $1 ORDER BY badge <> 'crown', badge", userID)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if out == nil {
		out = []string{}
	}
	return out, err
}

// Crowned tells if a user wears the crown.
func Crowned(ctx context.Context, db DB, userID string) (bool, error) {
	var yes bool
	err := db.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM badges WHERE user_id = $1 AND badge = 'crown')", userID).Scan(&yes)
	return yes, err
}

// LimitsOf returns a user's level and wish limits. A crown makes wishes last forever.
func LimitsOf(ctx context.Context, db DB, userID string) (Level, Limits, error) {
	level, err := LevelOf(ctx, db, userID)
	if err != nil {
		return level, Limits{}, err
	}
	limits := level.Limits()
	if limits.WishCap > 0 {
		crowned, err := Crowned(ctx, db, userID)
		if err != nil {
			return level, Limits{}, err
		}
		if crowned {
			limits.WindowDays = Forever
		}
	}
	return level, limits, nil
}

// badgesSQL is a column with the badges of p.user_id, crown first.
const badgesSQL = `coalesce((SELECT array_agg(b.badge ORDER BY b.badge <> 'crown', b.badge) FROM badges b WHERE b.user_id = p.user_id), '{}')`

// DB is a pool or a transaction.
type DB interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// LevelOf returns the level of a user.
func LevelOf(ctx context.Context, db DB, userID string) (Level, error) {
	var l Level
	err := db.QueryRow(ctx, `
		SELECT CASE
			WHEN EXISTS (SELECT 1 FROM identities WHERE user_id = $1 AND revoked_at IS NULL)
			  OR EXISTS (SELECT 1 FROM emails WHERE user_id = $1) THEN 'verified'
			WHEN EXISTS (SELECT 1 FROM profiles WHERE user_id = $1) THEN 'profile'
			ELSE 'guest' END`, userID).Scan(&l)
	return l, err
}

// Public is a profile.
type Public struct {
	Username    string   `json:"username"`
	DisplayName string   `json:"display_name"`
	Bio         string   `json:"bio"`
	Visibility  string   `json:"visibility"`
	Picture     *string  `json:"picture"` // GET /v1/pictures/{picture}
	Badges      []string `json:"badges"`
}

// Change holds the fields to update. Nil means no change.
type Change struct {
	DisplayName *string
	Bio         *string
	Visibility  *string
}

const (
	maxDisplayName = 40
	maxBio         = 160
)

var (
	ErrNoProfile     = errors.New("make a profile first")
	ErrHasProfile    = errors.New("this account already has a profile")
	ErrUsernameTaken = errors.New("that username is taken")
	ErrBadUsername   = errors.New("a username has 3 to 24 letters, numbers, dots or underscores, and starts and ends with a letter or number")
	ErrBadName       = errors.New("a name has 1 to 40 characters")
	ErrBadBio        = errors.New("a bio has up to 160 characters")
	ErrBadVisibility = errors.New("visibility must be everyone, link or hidden")
)

var usernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._]{1,22}[a-z0-9]$`)

// Names that would look like they speak for qpid.
var reserved = map[string]bool{
	"admin": true, "administrator": true, "help": true, "moderator": true, "official": true,
	"qpid": true, "root": true, "security": true, "staff": true, "support": true, "system": true, "team": true,
}

// CleanUsername returns the stored form of a username. "@Priya" becomes "priya".
func CleanUsername(s string) (string, error) {
	s = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(s), "@"))
	if !usernameRe.MatchString(s) {
		return "", ErrBadUsername
	}
	// "q.pid" would fool people as well as "qpid" does.
	if reserved[strings.NewReplacer(".", "", "_", "").Replace(s)] {
		return "", ErrUsernameTaken
	}
	return s, nil
}

// cleanText trims text and refuses characters that could break or reorder it.
func cleanText(s string, max int) (string, bool) {
	s = strings.TrimSpace(s)
	if !utf8.ValidString(s) || utf8.RuneCountInString(s) > max {
		return "", false
	}
	for _, r := range s {
		if unicode.IsControl(r) || r >= 0x202A && r <= 0x202E || r >= 0x2066 && r <= 0x2069 {
			return "", false
		}
	}
	return s, true
}

func cleanName(s string) (string, error) {
	s, ok := cleanText(s, maxDisplayName)
	// A name of only invisible characters is empty too.
	if !ok || !strings.ContainsFunc(s, unicode.IsGraphic) {
		return "", ErrBadName
	}
	return s, nil
}

// Create gives a user a profile. The username must already be clean.
func Create(ctx context.Context, db DB, userID, username, displayName string) error {
	name, err := cleanName(displayName)
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, "INSERT INTO profiles (user_id, username, display_name) VALUES ($1, $2, $3)", userID, username, name)
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" { // unique_violation
		if pg.ConstraintName == "profiles_pkey" {
			return ErrHasProfile
		}
		return ErrUsernameTaken
	}
	return err
}

// Get returns a user's own profile, or nil if they have none.
func Get(ctx context.Context, db DB, userID string) (*Public, error) {
	var p Public
	err := db.QueryRow(ctx, "SELECT username, display_name, bio, visibility, picture::text, "+badgesSQL+" FROM profiles p WHERE user_id = $1", userID).
		Scan(&p.Username, &p.DisplayName, &p.Bio, &p.Visibility, &p.Picture, &p.Badges)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// Update changes a user's own profile.
func Update(ctx context.Context, db DB, userID string, c Change) error {
	if c.DisplayName != nil {
		name, err := cleanName(*c.DisplayName)
		if err != nil {
			return err
		}
		c.DisplayName = &name
	}
	if c.Bio != nil {
		bio, ok := cleanText(*c.Bio, maxBio)
		if !ok {
			return ErrBadBio
		}
		c.Bio = &bio
	}
	if v := c.Visibility; v != nil && *v != "everyone" && *v != "link" && *v != "hidden" {
		return ErrBadVisibility
	}
	tag, err := db.Exec(ctx, `
		UPDATE profiles SET display_name = coalesce($2, display_name), bio = coalesce($3, bio),
			visibility = coalesce($4, visibility)
		WHERE user_id = $1`, userID, c.DisplayName, c.Bio, c.Visibility)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNoProfile
	}
	return nil
}
