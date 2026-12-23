@echo off
setlocal
cd /d "%~dp0app"
call npm ci || exit /b 1
call npm run generate || exit /b 1
if not exist android call npx cap add android || exit /b 1
call npx cap sync android || exit /b 1
cd android
call gradlew.bat assembleDebug || exit /b 1
echo APK: %CD%\app\build\outputs\apk\debug\app-debug.apk
