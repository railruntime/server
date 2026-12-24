// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"regexp"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/httpapi"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/migrations"
	"github.com/railruntime/server/web"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	password := os.Getenv("RAILRUNTIME_PASSWORD")
	if len(password) < 16 || len(password) > 512 {
		return errors.New("RAILRUNTIME_PASSWORD must contain 16–512 bytes")
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL required")
	}
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err = db.Exec(ctx, migrations.Roster); err != nil {
		return err
	}
	sim := economy.Store{DB: db}
	if err = sim.AdvanceDue(ctx,true,nil); err != nil {
		return err
	}
	worker, cancelWorker := context.WithCancel(ctx)
	defer cancelWorker()
	app := httpapi.New(roster.Store{DB: db}, web.Assets(), password)
	app.HandheldKey = os.Getenv("RAILRUNTIME_HANDHELD_KEY")
	if app.HandheldKey != "" && !regexp.MustCompile("^[0-9a-f]{64}$").MatchString(app.HandheldKey) {
		return errors.New("RAILRUNTIME_HANDHELD_KEY must contain 64 lowercase hex characters")
	}
	app.Devices, err = bench.Configure(os.Getenv("RAILRUNTIME_BENCHES"), os.Getenv("RAILRUNTIME_BENCH_KEY"), os.Getenv("RAILRUNTIME_BENCH_PORT"))
	if err != nil {
		return err
	}
	for _, device := range app.Devices {
		go device.Monitor.Run(worker, db)
	}
	stopHistory := app.StartHistory(db)
	defer stopHistory()
	go app.RunThrottle(worker)
	go app.RunReader(worker, roster.Store{DB: db})
	go app.RunTestTrain(worker)
	go sim.Run(worker, app.SimulationChanged)
	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	srv := http.Server{Addr: addr, Handler: app, BaseContext: func(net.Listener) context.Context { return ctx }, ReadTimeout: 10 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan error, 1)
	go func() { done <- srv.ListenAndServe() }()
	log.Print("Listening on ", addr)
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return srv.Shutdown(shutdown)
	}
}
