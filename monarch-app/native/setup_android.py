"""Run after `npx cap add android`. Inject Monarch's VPN service and bundled core."""
import os
import pathlib
import re
import shutil
import sys

root = pathlib.Path('android')
app = root / 'app'
main = app / 'src' / 'main'
pkg = main / 'java' / 'com' / 'kanairy' / 'monarch'
engine = pathlib.Path('engine') / 'src' / 'main'

if not engine.is_dir():
    sys.exit('Engine files missing from monarch-app/engine.')
if not (root / 'build.gradle').is_file() or not (app / 'build.gradle').is_file():
    sys.exit('Capacitor Android project is incomplete. Run `npx cap add android` first.')

(pkg / 'vpn').mkdir(parents=True, exist_ok=True)
for source in pathlib.Path('native').glob('*.kt'):
    shutil.copy2(source, pkg / 'vpn' / source.name)
shutil.copy2('native/MainActivity.java', pkg / 'MainActivity.java')

file_key = os.environ.get('FILE_KEY', '').strip()
if not re.fullmatch(r'[0-9a-fA-F]{64}', file_key):
    sys.exit('FILE_KEY secret is missing. Add a 64-character hexadecimal GitHub secret named FILE_KEY.')
(pkg / 'vpn' / 'MonarchKeys.kt').write_text(
    'package com.kanairy.monarch.vpn\n\nobject MonarchKeys {\n'
    f'    const val FILE_KEY_HEX = "{file_key.lower()}"\n'
    '}\n', encoding='utf-8'
)
shutil.copytree(engine, main, dirs_exist_ok=True)


def edit(path: pathlib.Path, transform):
    original = path.read_text(encoding='utf-8')
    updated = transform(original)
    if updated != original:
        path.write_text(updated, encoding='utf-8')
    return updated


def patch_root_gradle(text: str) -> str:
    if 'org.jetbrains.kotlin:kotlin-gradle-plugin' in text:
        return text
    if 'dependencies {' not in text:
        return text
    return text.replace(
        'dependencies {',
        "dependencies {\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.25'",
        1,
    )


def patch_app_gradle(text: str) -> str:
    changed = text
    if "apply plugin: 'kotlin-android'" not in changed:
        changed = changed.replace(
            "apply plugin: 'com.android.application'",
            "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'",
            1,
        )
    if 'useLegacyPackaging = true' not in changed:
        changed = changed.replace(
            'android {',
            "android {\n    packaging { jniLibs { useLegacyPackaging = true } }\n    kotlinOptions { jvmTarget = '17' }",
            1,
        )
    if "abiFilters 'arm64-v8a'" not in changed:
        changed = changed.replace(
            'defaultConfig {',
            "defaultConfig {\n        ndk { abiFilters 'arm64-v8a' }",
            1,
        )
    code = int(os.environ.get('MONARCH_VERSION_CODE', '7'))
    name = os.environ.get('MONARCH_VERSION_NAME', '1.4.5')
    changed, code_count = re.subn(r'versionCode\s+\d+', f'versionCode {code}', changed, count=1)
    changed, name_count = re.subn(
        r"versionName\s+(['\"])[^'\"]+\1",
        f'versionName "{name}"',
        changed,
        count=1,
    )
    if not code_count or not name_count:
        sys.exit('Could not set Android versionCode/versionName in app/build.gradle.')
    # Release builds are signed with the same keystore as earlier builds, so updates still install,
    # but the APK is no longer debuggable.
    if 'signingConfig signingConfigs.debug' not in changed:
        changed, releases = re.subn(r'(buildTypes\s*\{\s*release\s*\{)', r'\1\n            signingConfig signingConfigs.debug', changed, count=1)
        if not releases:
            sys.exit('Could not set the release signing key in app/build.gradle.')
    return changed


root_gradle = edit(root / 'build.gradle', patch_root_gradle)
if 'kotlin-gradle-plugin' not in root_gradle:
    sys.exit('Could not add or find the Kotlin Gradle plugin dependency.')
app_gradle = edit(app / 'build.gradle', patch_app_gradle)
if "apply plugin: 'kotlin-android'" not in app_gradle:
    sys.exit('Could not apply the Kotlin Android plugin.')
variables = root / 'variables.gradle'
if variables.exists():
    old = variables.read_text(encoding='utf-8')
    new = re.sub(r'minSdkVersion\s*=\s*\d+', 'minSdkVersion = 24', old)
    if new != old:
        variables.write_text(new, encoding='utf-8')


def patch_manifest(text: str) -> str:
    permissions = [
        'INTERNET', 'ACCESS_NETWORK_STATE', 'FOREGROUND_SERVICE',
        'FOREGROUND_SERVICE_SPECIAL_USE', 'POST_NOTIFICATIONS', 'WAKE_LOCK',
    ]
    additions = ''.join(
        f'    <uses-permission android:name="android.permission.{permission}" />\n'
        for permission in permissions
        if f'android.permission.{permission}' not in text
    )
    result = text
    if 'android:extractNativeLibs=' not in result:
        result = result.replace('<application', '<application android:extractNativeLibs="true"', 1)
    if additions:
        result = result.replace('<application', additions + '    <application', 1)
    service_name = 'android:name=".vpn.MonarchVpnService"'
    if service_name not in result:
        service = (
            '        <service android:name=".vpn.MonarchVpnService" '
            'android:permission="android.permission.BIND_VPN_SERVICE" '
            'android:exported="false" android:foregroundServiceType="specialUse">\n'
            '            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" '
            'android:value="vpn" />\n'
            '            <intent-filter><action android:name="android.net.VpnService" /></intent-filter>\n'
            '        </service>\n'
        )
        result = result.replace('</application>', service + '    </application>', 1)
    if result == text:
        return text
    return result


edit(main / 'AndroidManifest.xml', patch_manifest)
print('Monarch VPN engine injected; Android version set to ' + os.environ.get('MONARCH_VERSION_NAME', '1.4.5'))
