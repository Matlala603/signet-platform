#!/bin/sh
# Type-checks every Kotlin source against hand-written Android/Capacitor stand-ins (no Android SDK needed).
# This catches Kotlin errors only. It does not replace the real Gradle build.
set -e
root=$(cd "$(dirname "$0")/../.." && pwd); lib=${GRADLE_LIB:-/opt/gradle/lib}; out=$(mktemp -d)
jar() { ls "$lib"/$1-[0-9]*.jar | head -1; }
cp_c=$(jar kotlin-compiler-embeddable):$(jar kotlin-stdlib):$(jar kotlin-reflect):$(jar kotlin-script-runtime):$(jar kotlin-daemon-embeddable):$(jar trove4j):$(jar annotations):$(jar kotlinx-coroutines-core-jvm)
printf 'package com.kanairy.monarch.vpn\nobject MonarchKeys { const val FILE_KEY_HEX = "" }\n' > "$out/MonarchKeys.kt"
mkdir -p "$out/src"; cp -r "$root/test/kotlin/stubs/." "$root/test/kotlin/android-stubs/." "$out/src/"
javac -nowarn -d "$out/classes" $(find "$out/src" -name '*.java')
java -cp "$cp_c" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath "$out/classes:$(jar kotlin-stdlib)" -d "$out/kt" \
  "$root"/monarch-app/native/*.kt "$out/MonarchKeys.kt"
echo "kotlin sources compile against stand-ins"
rm -rf "$out"
