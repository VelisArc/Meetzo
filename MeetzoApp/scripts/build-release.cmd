@echo off
setlocal
set "NODE=C:\Users\MANOJ\AndroidBuild\node-v20.18.1-win-x64"
set "JAVA_HOME=C:\Users\MANOJ\AndroidBuild\jdk21\jdk-21.0.12.1+1"
set "ANDROID_HOME=C:\Users\MANOJ\AndroidBuild\sdk"
set "GRADLE=C:\Users\MANOJ\AndroidBuild\gradle-8.11.1\bin"
set "PATH=%NODE%;%GRADLE%;%JAVA_HOME%\bin;%PATH%"
set "SRC=C:\Users\MANOJ\Downloads\Meetzo\MeetzoApp"
set "BLD=C:\Users\MANOJ\AndroidBuild\mbuild"
set "KEY_DIR=C:\Users\MANOJ\Downloads\Meetzo-release-2.13.0-keys"
set "NEXT_TELEMETRY_DISABLED=1"

echo === 1/6 Sync changed source files ===
robocopy "%SRC%\src" "%BLD%\src" /MIR /NFL /NDL /NJH /NJS /NP >nul
if exist "%BLD%\src\app\opengraph-image.tsx" del /f /q "%BLD%\src\app\opengraph-image.tsx"
if exist "%BLD%\src\app\twitter-image.tsx" del /f /q "%BLD%\src\app\twitter-image.tsx"
copy /y "%SRC%\next.config.ts" "%BLD%\next.config.ts" >nul 2>&1
echo Sync complete.

echo === 2/6 Web production export ===
cd /d "%BLD%"
node --max-old-space-size=2048 ./node_modules/next/dist/bin/next build --webpack
if %ERRORLEVEL% neq 0 (
    echo Retrying web build with fresh cache...
    if exist "%BLD%\.next" rd /s /q "%BLD%\.next" 2>nul
    node --max-old-space-size=2048 ./node_modules/next/dist/bin/next build --webpack
)
if %ERRORLEVEL% neq 0 (
    echo WEB_BUILD_FAILED=%ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

echo === 3/6 Static export payload fix ===
node scripts/fix-next-static-export.mjs
if %ERRORLEVEL% neq 0 (
    echo EXPORT_FIX_FAILED=%ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

echo === 4/6 Capacitor sync android ===
call npx.cmd cap sync android
if %ERRORLEVEL% neq 0 (
    echo CAP_SYNC_FAILED=%ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

echo === 5/6 Gradle assembleRelease (Signed) ===
cd /d "%BLD%\android"
set "MEETZO_KEYSTORE_FILE=%KEY_DIR%\meetzo-play-upload-v2.jks"
set "MEETZO_KEYSTORE_PASSWORD=gSCJyDXXHKivBvqqkuwZ"
set "MEETZO_KEY_ALIAS=meetzo-upload"
set "MEETZO_KEY_PASSWORD=gSCJyDXXHKivBvqqkuwZ"
call gradle.bat assembleRelease --no-daemon --max-workers=1 --console=plain -Dorg.gradle.vfs.watch=false "-Dorg.gradle.jvmargs=-Xmx1024m -XX:MaxMetaspaceSize=256m -XX:+UseSerialGC"
if %ERRORLEVEL% neq 0 (
    echo ASSEMBLE_RELEASE_FAILED=%ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

echo === 6/6 Gradle bundleRelease (Signed) ===
call gradle.bat bundleRelease --no-daemon --max-workers=1 --console=plain -Dorg.gradle.vfs.watch=false "-Dorg.gradle.jvmargs=-Xmx1024m -XX:MaxMetaspaceSize=256m -XX:+UseSerialGC"
if %ERRORLEVEL% neq 0 (
    echo BUNDLE_RELEASE_FAILED=%ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

echo === 7/7 Copy artifacts to release folder ===
copy /y "%BLD%\android\app\build\outputs\apk\release\app-release.apk" "%KEY_DIR%\meetzo-release-20261016.apk"
copy /y "%BLD%\android\app\build\outputs\bundle\release\app-release.aab" "%KEY_DIR%\meetzo-release-20261016.aab"

echo === ALL BUILDS COMPLETED SUCCESSFULLY ===
