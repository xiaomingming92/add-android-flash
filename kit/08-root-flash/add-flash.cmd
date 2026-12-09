@echo off
rem add-flash launcher (Node). Real code: ..\tools\add-flash\
setlocal
set "NODE=%ADDFLASH_NODE%"
if defined NODE goto run
node --version >nul 2>nul
if errorlevel 1 goto nonode
set "NODE=node"
:run
%NODE% "%~dp0..\tools\add-flash\add-flash.mjs" %*
exit /b %errorlevel%
:nonode
echo [x] Node.js not found. Install Node 20+ or set ADDFLASH_NODE to node.exe
exit /b 1
