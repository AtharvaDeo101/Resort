@echo off
rem Double-click this on the front desk computer before scanning IDs.
title Resort scanner helper
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scan-helper.ps1"
if errorlevel 1 pause
