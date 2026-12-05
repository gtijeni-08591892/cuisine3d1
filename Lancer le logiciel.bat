@echo off
title Cuisine3D
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (python serveur.py) else (py -3 serveur.py)
if errorlevel 9009 echo Python n est pas installe. Installe-le depuis python.org puis relance.
pause
