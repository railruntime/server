package httpapi

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"github.com/railruntime/server/internal/activity"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/roster"
)

type account struct {
	Username string `json:"username"`
	Role     string `json:"role"`
	Disabled bool   `json:"disabled"`
}

func recordedBy(r *http.Request) string { return activity.Actor(r.Context()) }

const rounds = 600000

var usernamePattern = regexp.MustCompile("^[a-z][a-z0-9_-]{2,31}$")

func authenticate(s roster.Store, r *http.Request, name, password string, expected [32]byte) (account, bool, error) {
	if name == "" || name == "admin" {
		actual := sha256.Sum256([]byte(password))
		return account{Username: "admin", Role: "admin"}, subtle.ConstantTimeCompare(actual[:], expected[:]) == 1, nil
	}
	var a account
	var salt, verifier []byte
	var iterations int
	err := s.DB.QueryRow(r.Context(), "SELECT username,role,disabled,salt,verifier,iterations FROM local_account WHERE username=$1", name).Scan(&a.Username, &a.Role, &a.Disabled, &salt, &verifier, &iterations)
	if errors.Is(err, pgx.ErrNoRows) {
		// Keep the cost of unknown and disabled logins comparable to a wrong password.
		salt, verifier, iterations = make([]byte, 16), make([]byte, 32), rounds
	} else if err != nil {
		return account{}, false, err
	}
	actual, err := pbkdf2.Key(sha256.New, password, salt, iterations, 32)
	return a, subtle.ConstantTimeCompare(actual, verifier) == 1 && a.Username != "" && !a.Disabled, err
}

func manageAccounts(s roster.Store, w http.ResponseWriter, r *http.Request, revoke func(string)) {
	if r.Method == "GET" {
		rows, err := s.DB.Query(r.Context(), "SELECT username,role,disabled FROM local_account ORDER BY username")
		if err != nil {
			result(w, 500, nil, err)
			return
		}
		list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[account])
		result(w, 200, list, err)
		return
	}
	if r.Method != "POST" && r.Method != "PUT" {
		send(w, 405, "Unsupported method.")
		return
	}
	var in struct {
		account
		Password string
	}
	if !decode(w, r, &in) {
		return
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	if !usernamePattern.MatchString(in.Username) || in.Username == "admin" || (in.Role != "operator" && in.Role != "viewer") {
		send(w, 400, "Choose a valid role and a username other than admin. Use 3–32 letters, digits, underscores or hyphens, starting with a letter.")
		return
	}
	var salt, key []byte
	if in.Password != "" || r.Method == "POST" {
		if len(in.Password) < 16 || len(in.Password) > 512 {
			send(w, 400, "Use a password of 16–512 bytes.")
			return
		}
		salt = make([]byte, 16)
		rand.Read(salt)
		var err error
		key, err = pbkdf2.Key(sha256.New, in.Password, salt, rounds, 32)
		if err != nil {
			send(w, 500, "Could not save password.")
			return
		}
	}
	query := `INSERT INTO local_account(username,role,disabled,salt,verifier,iterations) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`
	status := 201
	if r.Method == "PUT" {
		query = `UPDATE local_account SET role=$2,disabled=$3,salt=coalesce($4::bytea,salt),verifier=coalesce($5::bytea,verifier),iterations=CASE WHEN $5 IS NULL THEN iterations ELSE $6 END WHERE username=$1`
		status = 200
	}
	tag, err := activity.Exec(r.Context(), s.DB, query, in.Username, in.Role, in.Disabled, salt, key, rounds)
	if err != nil {
		send(w, 500, "Could not save account.")
		return
	}
	if tag.RowsAffected() == 0 {
		if r.Method == "POST" {
			send(w, 409, "Username already taken.")
		} else {
			send(w, 404, "Unknown account.")
		}
		return
	}
	revoke(in.Username)
	send(w, status, in.account)
}
