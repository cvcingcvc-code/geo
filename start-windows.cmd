@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo 请安装 64 位 Node.js 24 LTS，再重新启动。
 exit /b 1
)
node scripts/check-node.mjs
if errorlevel 1 (
 echo 请切换到 Node.js 24.15 或更新的 24.x 版本。
 exit /b 1
)
call npm ci --no-fund --no-audit
if errorlevel 1 exit /b 1
call npm run db:migrate
if errorlevel 1 exit /b 1
call npm run build
if errorlevel 1 exit /b 1
echo 启动后请使用浏览器访问本机 3000 端口。
call npm start
