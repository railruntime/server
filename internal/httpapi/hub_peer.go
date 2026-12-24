// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"strings"

	"github.com/railruntime/server/internal/layout"
)

func peerToken(network, id, secret string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(network)) + "." + id + "." + secret
}

// Browser sessions grant no access. Require a hub credential.
// This simulator protocol is limited to a direct local connection.
func (server *Server) hubPeer(w http.ResponseWriter, r *http.Request) {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if !net.ParseIP(host).IsLoopback() || r.Header.Get("Origin") != "" || r.Header.Get("Forwarded") != "" || r.Header.Get("X-Forwarded-For") != "" {
		send(w, 403, "Direct loopback connection required.")
		return
	}
	auth, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	parts := strings.SplitN(auth, ".", 3)
	if !ok || len(parts) != 3 || len(auth) > 512 {
		send(w, 401, "Invalid hub credential.")
		return
	}
	network, err := base64.RawURLEncoding.DecodeString(parts[0])
	v, ok := server.detectors.Load(string(network))
	if err != nil || !ok {
		send(w, 401, "Invalid hub credential.")
		return
	}
	var in layout.PeerInput
	if !decode(w, r, &in) {
		return
	}
	out, changed, err := v.(*layout.Detectors).Exchange(parts[1], parts[2], in)
	if changed {
		server.publish("detection")
	}
	if errors.Is(err, layout.ErrPeer) {
		send(w, 401, "Invalid or expired hub credential.")
		return
	}
	if out.Secret != "" {
		out.Secret = peerToken(string(network), parts[1], out.Secret)
	}
	result(w, 200, out, err)
}
