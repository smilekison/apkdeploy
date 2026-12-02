#!/bin/sh
set -eu
mkdir -p /data/builds /data/workspaces /data/logs /data/cache/gradle /data/cache/npm
exec "$@"
