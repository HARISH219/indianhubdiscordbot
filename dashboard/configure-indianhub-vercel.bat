@echo off
cd /d "%~dp0"
title Indian Hub Dashboard - Discord OAuth
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0configure-indianhub-vercel.ps1"
