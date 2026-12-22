// SPDX-License-Identifier: AGPL-3.0-only

package web

import (
	"embed"
	"io/fs"
	"net/http"
)

//go:embed dist
var bundle embed.FS

func Assets() http.Handler {
	files, err := fs.Sub(bundle, "dist")
	if err != nil {
		panic(err)
	}
	return http.FileServerFS(files)
}
