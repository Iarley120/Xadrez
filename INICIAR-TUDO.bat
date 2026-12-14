@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo   XADREZ MESTRE AI - servidor local (modo offline/dev)
echo ============================================================
echo.
echo  SITE PERMANENTE 24/7 (nao precisa deste PC):
echo    https://xadrez-mestre-ai.onrender.com
echo.
echo  Este script sobe o servidor LOCAL + tunel temporario.
echo  Use apenas para testar/alterar o projeto no seu PC.
echo.

if not exist "node_modules" (
  echo Instalando dependencias pela primeira vez...
  call npm install
  echo.
)

echo [1/2] Subindo o servidor (Stockfish)...
start "Xadrez Server" cmd /k "node server.js"
timeout /t 3 >nul

echo [2/2] Abrindo o tunel publico (Cloudflare)...
echo.
echo  A URL https://....trycloudflare.com vai aparecer abaixo.
echo  Use ELA no PC e no celular (Google/Chrome). Nao tem tela de aviso.
echo  Para o site cair, feche esta janela.
echo.

"%~dp0cloudflared.exe" tunnel --url http://127.0.0.1:3000 --no-autoupdate

echo.
echo Tunel encerrado. Pressione qualquer tecla para fechar.
pause >nul
