// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/railruntime/server/internal/layout"
)

func TestPeerRequestBoundary(t *testing.T) {
	s := &Server{}
	s.detectors.Store("main", &layout.Detectors{})
	for _, tc := range []struct {
		addr, forwarded, token, body string
		want                         int
	}{
		{"192.0.2.1:42", "", "", "{}", 403},
		{"127.0.0.1:42", "192.0.2.1", "", "{}", 403},
		{"127.0.0.1:42", "", "", "{}", 401},
		{"127.0.0.1:42", "", peerToken("main", "missing", "bad"), "{}", 401},
		{"127.0.0.1:42", "", peerToken("main", "missing", "bad"), `{"hub":"other"}`, 400},
	} {
		req := httptest.NewRequest("POST", "/api/hub-peer", strings.NewReader(tc.body))
		req.RemoteAddr = tc.addr
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+tc.token)
		req.Header.Set("X-Forwarded-For", tc.forwarded)
		w := httptest.NewRecorder()
		s.hubPeer(w, req)
		if w.Code != tc.want {
			t.Fatal(tc, w.Code)
		}
	}
}
