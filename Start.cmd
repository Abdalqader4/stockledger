@echo off
cd /d "%~dp0"
set "TEMP=%CD%"
set "TMP=%CD%"
set "NODE_DISABLE_COMPILE_CACHE=1"
node server.mjs
if errorlevel 1 pause
