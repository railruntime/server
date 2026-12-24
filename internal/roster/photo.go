package roster

import (
	"context"
	"errors"
	"github.com/railruntime/server/internal/picture"

	"github.com/jackc/pgx/v5"
)

// A missing photo keeps the current image. An explicit empty value removes it.
type Input struct {
	LocomotivePreset  string `json:"locomotivePreset,omitempty"`
	PerformancePreset string `json:"performancePreset,omitempty"`
	FunctionTemplate  string `json:"functionTemplate,omitempty"`
	ProfileVersion    string `json:"profileVersion,omitempty"`
	Fields
	Photo []byte `json:"photo"`
}

func (in Input) Validate() (Equipment, error) {
	e, err := equipment(in.Fields)
	if err != nil || len(in.Photo) == 0 {
		return e, err
	}
	if err := picture.Validate(in.Photo); err != nil {
		return e, Invalid(err.Error())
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
