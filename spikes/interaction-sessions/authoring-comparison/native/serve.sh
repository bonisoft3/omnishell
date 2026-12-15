#!/bin/sh
set -eu
APP=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec python3 -m http.server 4311 --bind 127.0.0.1 --directory "$APP/dist"
