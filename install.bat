@echo off
rem AP Desk installer for this Windows user. Double-click it in the unpacked download. Safe to run again.
rem It needs no administrator rights: it writes only to the folder you choose, your own Start menu and Desktop,
rem and your own list of apps. The steps are in setup\install.mjs.
rem   install.bat            the installer page opens in your browser; this window shows each step as it finishes
rem   install.bat /console   the same questions here in this window instead
rem This window never closes by itself: at the end it waits at [1] Launch AP Desk, [2] Open Web UI, [Q] Exit,
rem and when something goes wrong it stays open with the reason and what to do.
setlocal EnableExtensions
cd /d "%~dp0"
title AP Desk setup
rem The name is drawn in block letters, which need the UTF-8 code page. When it cannot be set, the installer draws
rem plain letters instead. The colours are the console's own colour codes, which Node.js switches on in the
rem Windows 10 and 11 consoles; without them the same screen shows without colour.
set "OLDCP="
for /f "tokens=2 delims=:." %%c in ('chcp') do set "OLDCP=%%c"
if defined OLDCP set "OLDCP=%OLDCP: =%"
set "APD_UTF8="
chcp 65001 >nul 2>nul && set "APD_UTF8=1"
if not exist "%~dp0app\server.js" goto :notapp
set "PATH=%~dp0runtime\node;%PATH%;%ProgramFiles%\nodejs"
if not exist "%~dp0runtime\node\node.exe" call "%~dp0setup\get-node.bat"
node "%~dp0setup\check.mjs" node >nul 2>nul
if errorlevel 1 goto :nonode
node "%~dp0setup\install.mjs" %*
if errorlevel 1 goto :failed
call :oldcp
exit /b 0

:oldcp
if defined OLDCP chcp %OLDCP% >nul 2>nul
exit /b 0

:notapp
echo This folder does not hold AP Desk (there is no app\server.js). Unpack the whole download and try again.
echo.
echo Press any key to close this window.
pause >nul
call :oldcp
exit /b 1

:nonode
echo AP Desk could not get Node.js. Check your internet connection, then run install.bat again.
echo.
echo Press any key to close this window.
pause >nul
call :oldcp
exit /b 1

:failed
echo.
echo   The install did not finish. The installer page or the lines above say why.
echo   Run install.bat again once that is fixed. The install log in the data folder has every step.
echo.
echo   Press any key to close this window.
pause >nul
call :oldcp
exit /b 1
