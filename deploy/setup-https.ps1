# Run in an ADMINISTRATOR PowerShell, after setup-iis.ps1 worked:
#   powershell -ExecutionPolicy Bypass -File deploy\setup-https.ps1
# Gets a free, trusted Let's Encrypt certificate for the DuckDNS name (DNS check, so the private address is fine),
# binds it to the IIS site on port 443, opens the firewall, and switches the app to its https address.
# The DuckDNS token is typed at the prompt and is never written to disk by this script.
$ErrorActionPreference = "Stop"
$Domain   = "webmaster-demo.duckdns.org"
$SiteName = "WebMasterStudio"
$Project  = (Resolve-Path "$PSScriptRoot\..").Path

$elevated = [bool]((whoami /groups) -match "S-1-16-12288")
if (-not $elevated) { throw "Run this in an elevated PowerShell (title bar says 'Administrator')." }

Write-Host "1/6 Checking the name points to this network"
$ip = (Resolve-DnsName $Domain -Type A -ErrorAction Stop | Where-Object { $_.Type -eq "A" } | Select-Object -First 1).IPAddress
Write-Host "    $Domain -> $ip"

Write-Host "2/6 Installing the certificate tool (Posh-ACME)"
if (-not (Get-Module -ListAvailable -Name Posh-ACME)) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Force | Out-Null
  Install-Module -Name Posh-ACME -Scope AllUsers -Force -AllowClobber
}
Import-Module Posh-ACME

Write-Host "3/6 Requesting the certificate from Let's Encrypt"
do {
  $token = Read-Host "Paste your DuckDNS token (it is hidden and not saved), then press Enter" -AsSecureString
  if ($token.Length -lt 20) { Write-Warning "That was empty or too short. Paste the token again." }
} while ($token.Length -lt 20)
$contact = Read-Host "Email for expiry notices from Let's Encrypt (optional, press Enter to skip)"
if ($contact -and $contact -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') {
  Write-Warning "That does not look like an email address, so it is ignored."
  $contact = ""
}
Set-PAServer LE_PROD
$params = @{ Domain = $Domain; Plugin = "DuckDNS"; PluginArgs = @{ DuckDomain = @($Domain -replace '\.duckdns\.org$', ''); DuckToken = $token }; AcceptTOS = $true; Install = $true; Force = $true }
if ($contact) { $params.Contact = $contact }
Write-Host "    Working. This takes 2-4 minutes (it waits for DuckDNS to publish a DNS record). Do NOT press Ctrl+C." -ForegroundColor Yellow
$cert = New-PACertificate @params -Verbose
if (-not $cert) { throw "The certificate was not issued." }
Write-Host "    Issued. Valid until $($cert.NotAfter)"

Write-Host "4/6 Binding the certificate to the IIS site on port 443"
Import-Module WebAdministration
Get-WebBinding -Name $SiteName -Protocol https -ErrorAction SilentlyContinue | Remove-WebBinding
New-WebBinding -Name $SiteName -Protocol https -Port 443 -HostHeader $Domain -SslFlags 1
(Get-WebBinding -Name $SiteName -Protocol https).AddSslCertificate($cert.Thumbprint, "My")

Write-Host "5/6 Opening Windows Firewall for port 443"
if (-not (Get-NetFirewallRule -DisplayName "WebMasterStudio 443" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "WebMasterStudio 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow | Out-Null
}

Write-Host "6/6 Switching the app to https and restarting it"
$envFile = Join-Path $Project ".env.production.local"
$lines = @(Get-Content $envFile | Where-Object { $_ -notmatch "^(AUTH_URL|INSECURE_COOKIES)=" -and $_ -notmatch "^# The demo is plain http" })
$lines += "AUTH_URL=https://$Domain"
Set-Content -Path $envFile -Value $lines -Encoding ascii
# Tell the app the visitor used https (the proxy rule).
$webConfig = "C:\inetpub\webmasterstudio\web.config"
if (Test-Path $webConfig) { (Get-Content $webConfig -Raw) -replace 'name="HTTP_X_FORWARDED_PROTO" value="http"', 'name="HTTP_X_FORWARDED_PROTO" value="https"' | Set-Content $webConfig -Encoding utf8 }
Stop-ScheduledTask  -TaskName "WebMasterStudio app" -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*webmasterstudio-auth*next*start*3001*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-ScheduledTask -TaskName "WebMasterStudio app"

Write-Host ""
Write-Host "Done. Open https://$Domain" -ForegroundColor Green
Write-Host "Provider redirect URLs:" -ForegroundColor Green
foreach ($p in "google","microsoft","gitlab","discord") { Write-Host "  https://$Domain/api/auth/oauth/$p/callback" }
Write-Host "Renew in about 60 days by running this script again (the certificate lasts 90 days)."
