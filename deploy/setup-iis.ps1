# Run ONCE in an ADMINISTRATOR PowerShell:   powershell -ExecutionPolicy Bypass -File deploy\setup-iis.ps1
# Creates the IIS site (reverse proxy), the firewall rule, and a start-up task that keeps the app running.
$ErrorActionPreference = "Stop"
$SiteName = "WebMasterStudio"
$Port     = 8080
$NodePort = 3001
$SiteDir  = "C:\inetpub\webmasterstudio"
$Project  = (Resolve-Path "$PSScriptRoot\..").Path

# "High" integrity (S-1-16-12288) means this window really is elevated.
$who = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$elevated = [bool]((whoami /groups) -match "S-1-16-12288")
Write-Host "Running as: $who   Elevated: $elevated"
if (-not $elevated) {
  throw "This window is not elevated. Close it, right-click PowerShell, choose 'Run as administrator' (the title bar must say 'Administrator: Windows PowerShell'), and run the command again. If you have no administrator rights on this PC, ask IT to run it."
}
if (-not (Test-Path "$env:windir\system32\inetsrv\rewrite.dll")) {
  throw "IIS URL Rewrite is not installed. Install it from https://www.iis.net/downloads/microsoft/url-rewrite and run this again."
}
if (-not (Test-Path "$env:ProgramFiles\IIS\Application Request Routing\requestRouter.dll")) {
  throw "IIS Application Request Routing (ARR) is not installed. Install it from https://www.iis.net/downloads/microsoft/application-request-routing and run this again."
}
$appcmd = "$env:windir\system32\inetsrv\appcmd.exe"

Write-Host "1/5 Turning on the ARR proxy and allowing the forwarded headers"
# reverseRewriteHostInResponseHeaders must be False, otherwise ARR rewrites the Location header of the provider
# redirect (https://accounts.google.com/...) back to this server.
& $appcmd set config -section:system.webServer/proxy /enabled:True /preserveHostHeader:True /reverseRewriteHostInResponseHeaders:False /commit:apphost | Out-Null
foreach ($v in "HTTP_X_FORWARDED_FOR", "HTTP_X_FORWARDED_PROTO") {
  & $appcmd set config -section:system.webServer/rewrite/allowedServerVariables "/+[name='$v']" /commit:apphost 2>$null | Out-Null
}

Write-Host "2/5 Creating the IIS site on port $Port"
New-Item -ItemType Directory -Force $SiteDir | Out-Null
Copy-Item "$PSScriptRoot\web.config" "$SiteDir\web.config" -Force
if (-not (& $appcmd list apppool "/name:$SiteName")) { & $appcmd add apppool "/name:$SiteName" /managedRuntimeVersion: | Out-Null }
if (& $appcmd list site "/name:$SiteName") { & $appcmd delete site "$SiteName" | Out-Null }
& $appcmd add site "/name:$SiteName" "/bindings:http/*:${Port}:" "/physicalPath:$SiteDir" | Out-Null
& $appcmd set app "$SiteName/" "/applicationPool:$SiteName" | Out-Null
& $appcmd start site "$SiteName" | Out-Null

Write-Host "3/5 Opening Windows Firewall for port $Port"
if (-not (Get-NetFirewallRule -DisplayName "WebMasterStudio $Port" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "WebMasterStudio $Port" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
}

Write-Host "4/5 Registering the start-up task that runs the app"
$action   = New-ScheduledTaskAction -Execute "$Project\deploy\start-prod.cmd"
$trigger  = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName "WebMasterStudio app" -Action $action -Trigger $trigger -Settings $settings -User "SYSTEM" -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName "WebMasterStudio app"

Write-Host "5/5 Waiting for the app to answer"
$ok = $false
foreach ($i in 1..20) {
  Start-Sleep -Seconds 2
  try { if ((Invoke-WebRequest "http://127.0.0.1:$NodePort/api/auth/session" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { $ok = $true; break } } catch {}
}
if ($ok) { Write-Host "App is running." -ForegroundColor Green } else { Write-Warning "The app did not answer yet. Check $Project\deploy\logs\app.log" }
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1).IPAddress
Write-Host "Open http://${ip}:$Port from any computer on the network." -ForegroundColor Green
