# SPDX-License-Identifier: AGPL-3.0-only

FROM node:22-bookworm-slim AS ui
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-bookworm AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=ui /web/dist web/dist
RUN CGO_ENABLED=0 go build -buildvcs=false -trimpath -o /railruntime ./cmd/railruntime

FROM scratch
COPY LICENSE /LICENSE
COPY web/public/THIRD_PARTY_NOTICES.txt /THIRD_PARTY_NOTICES.txt
COPY --from=build /railruntime /railruntime
USER 65532:65532
ENTRYPOINT ["/railruntime"]
