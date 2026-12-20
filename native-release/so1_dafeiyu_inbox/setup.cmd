@echo off
setlocal
chcp 65001 >nul
echo SO1 - dsh-pet
py -3 -c "import sys;sys.exit(sys.version_info[:2] < (3,10))" >nul 2>&1
if not errorlevel 1 goto launcher
python -c "import sys;sys.exit(sys.version_info[:2] < (3,10))" >nul 2>&1
if not errorlevel 1 goto python
echo 未检测到 Python 3.10 或更高版本。请安装 Python 并勾选 Add Python to PATH。
echo https://www.python.org/downloads/windows/
set "result=1"
goto done
:launcher
py -3 -X utf8 "%~dp0install.py" --interactive
goto finish
:python
python -X utf8 "%~dp0install.py" --interactive
:finish
set "result=%errorlevel%"
:done
echo.
pause
exit /b %result%
