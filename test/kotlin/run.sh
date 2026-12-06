#!/bin/sh
# Compiles the real XrayConfigFactory.kt and MonarchCrypto.kt for the JVM, with small stand-ins
# for Android classes, and checks them against files made by the backend. Set GRADLE_LIB if needed.
set -e
root=$(cd "$(dirname "$0")/../.." && pwd); lib=${GRADLE_LIB:-/opt/gradle/lib}; out=$(mktemp -d)
jar() { ls "$lib"/$1-[0-9]*.jar | head -1; }
cp_c=$(jar kotlin-compiler-embeddable):$(jar kotlin-stdlib):$(jar kotlin-reflect):$(jar kotlin-script-runtime):$(jar kotlin-daemon-embeddable):$(jar trove4j):$(jar annotations):$(jar kotlinx-coroutines-core-jvm)
key=$(printf 'ab%.0s' $(seq 32))
printf 'package com.kanairy.monarch.vpn\nobject MonarchKeys { const val FILE_KEY_HEX = "%s" }\n' "$key" > "$out/MonarchKeys.kt"
javac -nowarn -d "$out/classes" $(find "$root/test/kotlin/stubs" -name '*.java')
java -cp "$cp_c" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -nowarn -no-stdlib -no-reflect -classpath "$out/classes:$(jar kotlin-stdlib)" -d "$out/classes" \
  "$root/monarch-app/native/XrayConfigFactory.kt" "$root/monarch-app/native/MonarchCrypto.kt" "$out/MonarchKeys.kt" "$root/test/kotlin/Harness.kt"
FILE_KEY=$key node -e '
const [root,out]=process.argv.slice(1),fs=require("fs"),{seal}=require(root+"/monarch-api/crypto"),{nodeLink}=require(root+"/monarch-api/lib/pxxl");
const l=nodeLink({uuid:"11111111-2222-3333-4444-555555555555",path:"/abc",name:"N 1"},"n.pxxl.pro");
fs.writeFileSync(out+"/link",l);fs.writeFileSync(out+"/ok.monarch",seal({v:1,name:"N 1",exp:null,config:l}));fs.writeFileSync(out+"/new.monarch",seal({v:2,config:l}));' "$root" "$out"
java -cp "$out/classes:$(jar kotlin-stdlib)" HarnessKt "$out/ok.monarch" "$out/link" "$out/new.monarch" "$out/phone.monarch"
FILE_KEY=$key node -e 'const [root,f]=process.argv.slice(1),o=require(root+"/monarch-api/crypto").open(require("fs").readFileSync(f));if(o.name!=="Mine")process.exit(1);console.log("PASS backend opens the phone-made file")' "$root" "$out/phone.monarch"
rm -rf "$out"
