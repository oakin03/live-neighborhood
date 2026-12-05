@echo off
rem Canli Mahalle watchdog baslatici. Zamanlanmis gorev veya cift tiklama ile calisir.
rem Kullanim: start-watchdog.cmd [--mock] [--no-build]
cd /d "%~dp0..\.."
title Canli Mahalle - watchdog
call npm run watchdog -- %*
