#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build/core
find src/main/java src/vulkan/java legacy/src/Simulation/Weather src/test/java -name '*.java' -print0 | xargs -0 javac --release 21 -encoding UTF-8 -cp 'lib/*' -d build/core
java --enable-native-access=ALL-UNNAMED -Djava.awt.headless=true -cp 'build/core:lib/*' smarthome.CoreTest