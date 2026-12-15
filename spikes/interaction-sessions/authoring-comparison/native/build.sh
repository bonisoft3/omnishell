#!/bin/sh
set -eu
APP=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$APP/../../../../../.." && pwd)
cd "$ROOT"
mise exec -- deno run -A --config plugins/pronto/bundle/deno.json plugins/pronto/bundle/bundle.ts "$APP" --omnishell plugins/omnishell --mecha libraries/mecha --out "$APP/dist"
