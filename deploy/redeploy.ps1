# Run in an ADMINISTRATOR PowerShell after you change the code:
#   powershell -ExecutionPolicy Bypass -File deploy\redeploy.ps1
# Stops the running app, rebuilds it, and starts it again. IIS and HTTPS stay as they are.
$ErrorActionPreference = "Stop"
$Project = (Resolve-Path "$PSScriptRoot\..").Path
$elevated = [bool]((whoami /groups) -match "S-1-16-12288")
if (-not $elevated) { throw "Run this in an elevated PowerShell (title bar says 'Administrator')." }

Write-Host "1/3 Stopping the app"
Stop-ScheduledTask -TaskName "WebMasterStudio app" -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*webmasterstudio-auth*next*start*3001*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

Write-Host "2/3 Building (about a minute)"
Push-Location $Project
try { npm run build; if ($LASTEXITCODE -ne 0) { throw "The build failed. The app was not restarted." } } finally { Pop-Location }

Write-Host "3/3 Starting the app"
Start-ScheduledTask -TaskName "WebMasterStudio app"
$ok = $false
foreach ($i in 1..20) {
  Start-Sleep -Seconds 2
  try { if ((Invoke-WebRequest "http://127.0.0.1:3001/api/auth/session" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { $ok = $true; break } } catch {}
}
if ($ok) { Write-Host "App is running again. Open https://webmaster-demo.duckdns.org" -ForegroundColor Green } else { Write-Warning "The app did not answer yet. Check $Project\deploy\logs\app.log" }
