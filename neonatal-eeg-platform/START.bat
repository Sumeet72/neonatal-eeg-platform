@echo off
title Neonatal EEG project
cd /d "%~dp0"
set "OLD=%USERPROFILE%\OneDrive\Desktop\neonatal-eeg-platform"
if exist ".original_project.txt" set /p OLD=<.original_project.txt
:find
if exist "%OLD%\.venv\Scripts\python.exe" goto start
echo Your first project folder, which holds Python and the EEG data, was not found at:
echo   %OLD%
set /p "OLD=Paste its full location, without quotes, and press Enter: "
goto find
:start
"%OLD%\.venv\Scripts\python.exe" run_project.py menu --source "%OLD%"
echo.
pause
