@echo off
setlocal
cd /d "%~dp0"
set "ELECTRON_DISABLE_SANDBOX=1"
set "ELECTRON_RUN_AS_NODE="
set "EXE="
set "DATADIR="
set "DEV=0"
for %%F in ("%~dp0*.exe") do (
  if not defined EXE (
    set "EXE=%%~fF"
    set "DATADIR=%~dp0EquilibraGrowData"
  )
)
for %%F in ("%~dp0release\*.exe") do (
  if not defined EXE (
    set "EXE=%%~fF"
    set "DATADIR=%~dp0release\EquilibraGrowData"
  )
)
if not defined EXE for %%F in ("%~dp0release\win-unpacked\*.exe") do (
  if not defined EXE (
    set "EXE=%%~fF"
    set "DATADIR=%~dp0release\EquilibraGrowData"
  )
)
if not defined EXE if exist "%~dp0node_modules\electron\dist\electron.exe" (
  set "EXE=%~dp0node_modules\electron\dist\electron.exe"
  set "DATADIR=%~dp0EquilibraGrowData"
  set "DEV=1"
)
if not defined EXE (
  echo.
  echo EquilibraGrow executable was not found.
  echo Check release and node_modules, then run: npm install ^&^& npm run build
  echo.
  pause
  exit /b 1
)
if not exist "%DATADIR%" mkdir "%DATADIR%"
set "EQUILIBRAGROW_DATA_DIR=%DATADIR%"
if "%DEV%"=="1" (
  start "" "%EXE%" "%~dp0" --user-data-dir="%DATADIR%\electron-profile" --no-sandbox
) else (
  start "" "%EXE%" --user-data-dir="%DATADIR%\electron-profile" --no-sandbox
)
exit /b 0
