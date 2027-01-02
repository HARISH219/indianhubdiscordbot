$ErrorActionPreference = 'Stop'

$DashboardRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BotRoot = Split-Path -Parent $DashboardRoot
$RootEnv = Join-Path $BotRoot '.env'
$ProductionUrl = 'https://testingdashboard-two.vercel.app'
$ClientId = '1587523381824331938'
$OwnerId = '359747431036092417'

function Read-DotEnvValue([string]$Name) {
  $match = Get-Content $RootEnv | Where-Object { $_ -match "^$([regex]::Escape($Name))=" } | Select-Object -First 1
  if (-not $match) { return '' }
  return ($match -split '=', 2)[1].Trim()
}

function ConvertFrom-Secure([Security.SecureString]$Value) {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

$VercelCli = Get-ChildItem "$env:LOCALAPPDATA\npm-cache\_npx" -Recurse -Filter vc.js -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match 'vercel\\dist\\vc\.js$' } |
  Select-Object -First 1 -ExpandProperty FullName

if (-not $VercelCli) {
  Write-Host 'Vercel CLI is missing. Run deploy-vercel.bat once, then retry.' -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}

$BotToken = Read-DotEnvValue 'BOT_TOKEN'
if (-not $BotToken) {
  Write-Host 'BOT_TOKEN was not found in the parent .env file.' -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}

Write-Host ''
Write-Host 'Indian Hub Dashboard - Discord OAuth Setup' -ForegroundColor Yellow
Write-Host 'The secret is entered securely and is never printed or written locally.'
Write-Host ''
$ClientSecret = ConvertFrom-Secure (Read-Host 'Paste the INDIAN HUB Discord application client secret' -AsSecureString)
if (-not $ClientSecret) {
  Write-Host 'Client secret is required.' -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}

$DatabaseUrl = ConvertFrom-Secure (Read-Host 'Paste the Neon pooled DATABASE_URL, or press Enter to deploy without database storage' -AsSecureString)

$SecretBytes = New-Object byte[] 48
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($SecretBytes)
$NextAuthSecret = [Convert]::ToBase64String($SecretBytes)

function Set-VercelVariable([string]$Name, [string]$Value, [bool]$Sensitive = $true) {
  $psi = New-Object Diagnostics.ProcessStartInfo
  $psi.FileName = (Get-Command node.exe).Source
  $typeFlag = if ($Sensitive) { '--sensitive' } else { '--no-sensitive' }
  $psi.Arguments = "`"$VercelCli`" env add $Name --environment production --force --confirm-name $Name $typeFlag --yes"
  $psi.WorkingDirectory = $DashboardRoot
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($psi)
  $process.StandardInput.WriteLine($Value)
  $process.StandardInput.Close()
  $stdout = $process.StandardOutput.ReadToEnd()
  $stderr = $process.StandardError.ReadToEnd()
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) {
    throw "Failed to set $Name. $stderr $stdout"
  }
  Write-Host "  set $Name" -ForegroundColor Green
}

Set-VercelVariable 'NEXTAUTH_URL' $ProductionUrl $false
Set-VercelVariable 'NEXTAUTH_SECRET' $NextAuthSecret $true
Set-VercelVariable 'DISCORD_CLIENT_ID' $ClientId $false
Set-VercelVariable 'DISCORD_CLIENT_SECRET' $ClientSecret $true
Set-VercelVariable 'DISCORD_BOT_TOKEN' $BotToken $true
Set-VercelVariable 'BOT_OWNER_IDS' $OwnerId $false
Set-VercelVariable 'ADMIN_DISCORD_IDS' $OwnerId $false
if ($DatabaseUrl) { Set-VercelVariable 'DATABASE_URL' $DatabaseUrl $true }

Write-Host ''
Write-Host 'Publishing production deployment...' -ForegroundColor Yellow
& node $VercelCli --prod --yes
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Deployment failed. Read the error above.' -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit $LASTEXITCODE
}

Write-Host ''
Write-Host 'OAuth environment and production deployment are complete.' -ForegroundColor Green
Write-Host 'Required Discord redirect:' -ForegroundColor Yellow
Write-Host 'https://testingdashboard-two.vercel.app/api/auth/callback/discord'
Read-Host 'Press Enter to close'
