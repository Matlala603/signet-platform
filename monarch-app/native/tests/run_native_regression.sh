#!/bin/sh
# No SDK/Gradle build: compile pure configuration/probe logic against an Android API jar.
# NATIVE_TEST_DEPS must contain android.jar, kotlin-compiler.jar, kotlin-stdlib.jar,
# trove4j.jar and annotations.jar. The prepared review environment uses the default below.
set -eu
base=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
deps=${NATIVE_TEST_DEPS:-/tmp/monarch-native-check}
[ -f "$deps/android.jar" ] && [ -f "$deps/kotlin-compiler.jar" ] || {
  echo 'Set NATIVE_TEST_DEPS to the isolated Kotlin/Android API dependency directory.' >&2
  exit 1
}
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
java -cp "$deps/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect \
  -classpath "$deps/android.jar:$deps/kotlin-stdlib.jar" -d "$out" \
  "$base/XrayConfigFactory.kt" "$base/ServerProber.kt" "$base/EngineManager.kt" "$base/HaTunnelConfig.kt" "$base/tests/NativeRegression.kt"
java -cp "$out:$deps/android.jar:$deps/kotlin-stdlib.jar" NativeRegressionKt
