package roster

import (
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"

	"github.com/jackc/pgx/v5"
)

// A missing photo keeps the current image. An explicit empty value removes it.
type Input struct {
	Fields
	Photo []byte `json:"photo"`
}

func (in Input) validate() (Equipment, error) {
	e, err := equipment(in.Fields)
	if err != nil || len(in.Photo) == 0 {
		return e, err
	}
	if len(in.Photo) > 5<<20 {
		return e, Invalid("Choose a photo up to 5 MiB.")
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(in.Photo))
	if err != nil || (format != "jpeg" && format != "png") {
		return e, Invalid("Choose a JPEG or PNG photo.")
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 16000000/cfg.Height {
		return e, Invalid("Choose a photo up to 16 megapixels.")
	}
	if _, _, err = image.Decode(bytes.NewReader(in.Photo)); err != nil {
		return e, Invalid("This photo could not be decoded.")
	}
	return e, nil
}

func (s Store) Photo(ctx context.Context, id string) ([]byte, error) {
	var data []byte
	err := s.DB.QueryRow(ctx, "SELECT photo FROM equipment WHERE id::text=$1 AND photo IS NOT NULL", id).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return data, err
}
