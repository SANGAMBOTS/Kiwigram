@echo off
setlocal
cd /d "%~dp0"
set "npm_config_cache=%~dp0..\.gradle\kiwi-npm"
if not exist node_modules\.bin\vite.cmd (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 exit /b 1
)
if /i "%~1"=="rebuild" goto build
if exist .cache\kiwi-web\index.html goto serve
:build
node kiwi-build.mjs
if errorlevel 1 exit /b 1
:serve
node kiwi-build.mjs --serve
