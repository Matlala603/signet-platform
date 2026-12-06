"""Run after `npx cap add android`. Adds the Monarch VPN engine to the generated Android project."""
import pathlib, re, shutil, sys

root = pathlib.Path('android'); app = root / 'app'; main = app / 'src' / 'main'
pkg = main / 'java' / 'com' / 'kanairy' / 'monarch'
eng = pathlib.Path('engine') / 'src' / 'main'
if not eng.is_dir():
    sys.exit('Engine files missing from monarch-app/engine.')

(pkg / 'vpn').mkdir(parents=True, exist_ok=True)
for f in pathlib.Path('native').glob('*.kt'):
    shutil.copy(f, pkg / 'vpn' / f.name)
shutil.copy('native/MainActivity.java', pkg / 'MainActivity.java')
import os
key = os.environ.get('FILE_KEY', '').strip()
if not re.fullmatch(r'[0-9a-fA-F]{64}', key):
    sys.exit('FILE_KEY secret is missing. Add a 64 character hex key as a GitHub secret named FILE_KEY.')
(pkg / 'vpn' / 'MonarchKeys.kt').write_text('package com.kanairy.monarch.vpn\n\nobject MonarchKeys {\n    const val FILE_KEY_HEX = "%s"\n}\n' % key.lower())
shutil.copytree(eng, main, dirs_exist_ok=True)

def edit(path, fn):
    s = path.read_text(); n = fn(s)
    if n == s: sys.exit('Could not patch ' + str(path))
    path.write_text(n)

edit(root / 'build.gradle', lambda s: s.replace('dependencies {', "dependencies {\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.25'", 1))
def app_gradle(s):
    s = s.replace("apply plugin: 'com.android.application'", "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'", 1)
    s = s.replace('android {', "android {\n    packaging { jniLibs { useLegacyPackaging = true } }\n    kotlinOptions { jvmTarget = '17' }", 1)
    s = s.replace('defaultConfig {', "defaultConfig {\n        ndk { abiFilters 'arm64-v8a' }", 1)
    return s
edit(app / 'build.gradle', app_gradle)
def add_dep(s):
    if 'security-crypto' in s: return s
    return s.replace('dependencies {', "dependencies {\n    implementation 'androidx.security:security-crypto:1.1.0-alpha06'\n    implementation 'com.github.mwiede:jsch:2.28.9'", 1)
edit(app / 'build.gradle', add_dep)
vg = root / 'variables.gradle'
if vg.exists(): edit(vg, lambda s: re.sub(r'minSdkVersion\s*=\s*\d+', 'minSdkVersion = 24', s))

def manifest(s):
    perms = ''.join('    <uses-permission android:name="android.permission.%s" />\n' % p for p in
        ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_SPECIAL_USE', 'POST_NOTIFICATIONS', 'WAKE_LOCK', 'ACCESS_NETWORK_STATE'])
    svc = ('        <service android:name=".vpn.MonarchVpnService" android:permission="android.permission.BIND_VPN_SERVICE" '
           'android:exported="false" android:foregroundServiceType="specialUse">\n'
           '            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="vpn" />\n'
           '            <intent-filter><action android:name="android.net.VpnService" /></intent-filter>\n        </service>\n')
    s = s.replace('<application', '<application android:extractNativeLibs="true"', 1)
    s = s.replace('    <application', perms + '    <application', 1)
    return s.replace('</application>', svc + '    </application>', 1)
edit(main / 'AndroidManifest.xml', manifest)
print('Monarch VPN engine added')
