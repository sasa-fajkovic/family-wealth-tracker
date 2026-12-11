#!/bin/sh
set -eu

if [ "$(id -u)" = "0" ]; then
  exec su-exec node:node node /app/dist/cli/setPassword.js "$@"
fi

exec node /app/dist/cli/setPassword.js "$@"
