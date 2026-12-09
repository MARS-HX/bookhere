@echo off
setlocal
cd /d "%~dp0"
set "BOOKHERE_SOURCE_ELECTRON=%~dp0node_modules\electron\dist\electron.exe"
if not exist "%BOOKHERE_SOURCE_ELECTRON%" set "BOOKHERE_SOURCE_ELECTRON=%TEMP%\bookhere-electron-41-smoke\electron.exe"
if exist "%BOOKHERE_SOURCE_ELECTRON%" (
  start "" "%BOOKHERE_SOURCE_ELECTRON%" "%CD%" %*
  exit /b
)
call npm run desktop -- %*

