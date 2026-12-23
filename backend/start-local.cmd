@echo off
setlocal
cd /d "%~dp0"
set "PGROOT=C:\Development\tools\monday-postgres"
set "PATH=C:\Development\langs\java\jdk-21\bin;C:\Development\langs\python\3.13;C:\Development\sdk\android\platform-tools;%PGROOT%\node_modules\@embedded-postgres\windows-x64\native\bin;%PATH%"
pg_ctl -D "%PGROOT%\data" status >nul 2>&1
if errorlevel 1 (
  pg_ctl -D "%PGROOT%\data" -l "%PGROOT%\server.log" -o "-h 127.0.0.1 -p 55432" -w start || exit /b 1
)
adb reverse tcp:8000 tcp:8000 || echo connect phone with ADB and retry adb reverse tcp:8000 tcp:8000
.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --no-access-log
