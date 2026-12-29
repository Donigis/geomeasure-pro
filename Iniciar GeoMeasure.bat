@echo off
chcp 65001 >nul
title GeoMeasure Pro
cd /d "%~dp0"
netstat -ano | findstr /r /c:":5173 .*LISTENING" >nul
if not errorlevel 1 (
  echo  O GeoMeasure ja esta aberto. Mostrando no navegador...
  start "" http://localhost:5173
  exit /b 0
)
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Falta instalar o Node.js neste computador.
  echo  Baixe a versao LTS em https://nodejs.org , instale e abra este arquivo de novo.
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Primeira vez: instalando componentes, aguarde alguns minutos...
  call npm install
  if errorlevel 1 (
    echo  A instalacao falhou. Verifique a internet e tente de novo.
    pause
    exit /b 1
  )
)
echo.
echo  Abrindo o GeoMeasure Pro no navegador.
echo  Deixe esta janela aberta enquanto usa o programa.
echo.
call npm run dev -- --open
pause