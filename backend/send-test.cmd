@echo off
setlocal
cd /d "%~dp0"
set "MONDAY_ROUTE=direct"
if /I "%~1"=="cns" set "MONDAY_ROUTE=cns"
.venv\Scripts\python.exe -c "import main,subprocess,sys; c=main.db(); rows=c.execute('SELECT device FROM monday.tokens WHERE provider=%%s',('fcm',)).fetchall(); c.close(); len(rows)==1 or sys.exit('Expected one test device. Use send.py for explicit targeting.'); sys.exit(subprocess.call([sys.executable,'send.py',str(rows[0][0]),'1','fcm','%MONDAY_ROUTE%']))"
