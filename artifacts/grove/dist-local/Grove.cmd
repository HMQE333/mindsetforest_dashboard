@echo off
title Grove
cd /d "%~dp0"
where node >nul 2>nul || (echo Grove needs Node.js 22.13 or newer: https://nodejs.org & pause & exit /b 1)
node grove.mjs
if errorlevel 1 pause
