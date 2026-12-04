@echo off
rem AP Desk: stops the desk cleanly, also when it runs in the background. Your data stays in the data folder.
rem The window says in one line what happened and closes by itself after a few seconds; when the desk does not
rem stop, it stays open with what to do. The icon by the clock goes once the desk has stopped.
setlocal EnableExtensions
cd /d "%~dp0"
title Stop AP Desk
set "PATH=%~dp0runtime\node;%PATH%;%ProgramFiles%\nodejs"
echo Stopping AP Desk ...
node "%~dp0setup\check.mjs" stop
rem 0 stopped, 1 was not running, 2 it still answers
if errorlevel 2 goto :stillrunning
if errorlevel 1 goto :notrunning
echo AP Desk has stopped. Your data is kept.
timeout /t 5 >nul
exit /b 0

:notrunning
echo AP Desk was not running.
timeout /t 5 >nul
exit /b 0

:stillrunning
echo AP Desk did not stop. It still answers after 25 seconds.
echo Restart the PC to stop it, or end "Node.js JavaScript Runtime" in Task Manager, then try again.
echo Press any key to close this window.
pause >nul
exit /b 1
