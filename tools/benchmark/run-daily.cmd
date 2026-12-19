@echo off
cd /d "%~dp0\..\.."
node tools\benchmark\run-daily.mjs %*
