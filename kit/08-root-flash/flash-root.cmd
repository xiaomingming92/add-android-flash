@echo off
rem Legacy entry point: forwards to add-flash.cmd (Node implementation).
setlocal
call "%~dp0add-flash.cmd" %*
