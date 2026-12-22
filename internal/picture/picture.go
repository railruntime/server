// Package picture validates raster images before local storage.
package picture

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
)

func Validate(data []byte) error {
	if len(data) > 5<<20 {
		return errors.New("Choose an image up to 5 MiB.")
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "jpeg" && format != "png") {
		return errors.New("Choose a JPEG or PNG image.")
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 16000000/cfg.Height {
		return errors.New("Choose an image up to 16 megapixels.")
	}
	if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		return errors.New("This image could not be decoded.")
	}
	return nil
}
