@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "python=%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\python\python.exe"
if exist "%python%" goto start
set "python=python.exe"
:start
"%python%" -I -B -X utf8 "%~dp0install-native.py"
set "result=%ERRORLEVEL%"
echo.
pause
exit /b %result%
