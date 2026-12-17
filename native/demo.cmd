@echo off
setlocal
cd /d "%~dp0"
BetterBili.TestHost.exe
set "result=%errorlevel%"
pause
exit /b %result%
