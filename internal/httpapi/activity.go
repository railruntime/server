package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/roster"
)

func listActivity(s roster.Store, w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" {
		send(w, 405, "Unsupported method.")
		return
	}
	query := r.URL.Query()
	var before int64
	if raw := query.Get("before"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n < 1 {
			send(w, 400, "Invalid activity cursor.")
			return
		}
		before = n
	}
	q := strings.TrimSpace(query.Get("q"))
	if len(q) > 512 || strings.ContainsRune(q, 0) {
		send(w, 400, "Invalid activity search.")
		return
	}
	entries, err := activity.List(r.Context(), s.DB, before, query.Get("area"), q)
	result(w, 200, entries, err)
}
