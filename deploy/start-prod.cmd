@echo off
rem Starts the production build on 127.0.0.1:3001. IIS forwards http://<server-ip>:8080 to it.
cd /d "%~dp0.."
set NODE_ENV=production
if not exist "deploy\logs" mkdir "deploy\logs"
"C:\Program Files\nodejs\node.exe" node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3001 >> "deploy\logs\app.log" 2>&1
