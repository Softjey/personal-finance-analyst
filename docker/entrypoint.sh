#!/bin/sh
# Hosts such as Railway mount disks owned by root. Hand the data folder to the unprivileged "node"
# user and run the server as that user. `exec` keeps it as PID 1, so it receives SIGTERM.
set -e
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$DATA_DIR"
  find "$DATA_DIR" ! -user node -exec chown -h node:node {} +
  exec su-exec node "$@"
fi
exec "$@"
