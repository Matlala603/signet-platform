#!/bin/sh
# JVM-only checks for HA profile parsing, engine ownership and SSH host-key pin helpers.
# Interface stubs are compile-time stand-ins; this does not simulate a server or SSH session.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/classes"
find "$root/test/kotlin/stubs" \
     "$root/test/kotlin/android-stubs/com/jcraft" \
     "$root/test/kotlin/android-stubs/android/util" \
     -name '*.java' -print0 | xargs -0 javac -nowarn -d "$out/classes"
kotlinc -classpath "$out/classes" \
  "$root/monarch-app/native/EngineManager.kt" \
  "$root/monarch-app/native/HaTunnelConfig.kt" \
  "$root/monarch-app/native/HaSshRuntime.kt" \
  "$root/test/kotlin/HaConfigRegression.kt" \
  -d "$out/ha-regression.jar"
kotlin -classpath "$out/classes:$out/ha-regression.jar" HaConfigRegressionKt
