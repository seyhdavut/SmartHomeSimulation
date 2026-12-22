#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export STUDIO_JAVA_HOME="${STUDIO_JAVA_HOME:-$HOME/.local/opt/jdk21}"
export PATH="$HOME/.local/opt/node24/bin:$PATH"

node scripts/build-java.mjs
npm --prefix studio run build
npm --prefix studio start
