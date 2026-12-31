@echo off
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\Carbon Suite.exe" "%~dp0app.asar\dist\ai.cjs" %*
exit /b %errorlevel%
