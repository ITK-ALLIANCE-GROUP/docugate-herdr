# DocuGate for Herdr in one command (Windows, PowerShell):
#
#   irm https://raw.githubusercontent.com/ITK-ALLIANCE-GROUP/docugate-herdr/main/get.ps1 | iex
#
# 1. Herdr, with its own installer, if it is not there yet.
# 2. Node.js, which the pack needs, with winget if it is missing.
# 3. The DocuGate pack (layouts and mods), from GitHub. Running it again updates it.

# Its own scope and throw, not exit: under `irm | iex`, exit would close the person's window.
& {
$ErrorActionPreference = "Stop"
function Update-Path { $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") }

if (-not (Test-Path (Join-Path $env:LOCALAPPDATA "Programs\herdr-app\herdr-app.exe"))) {
    Write-Host "Installing Herdr..."
    irm https://releases.herdr.dev/app/install.ps1 | iex
    Update-Path
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw "DocuGate needs Node.js. Install it from https://nodejs.org, then run this again." }
    Write-Host "Installing Node.js..."
    winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
    Update-Path
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js installed: open a new PowerShell window and run this again." }
}

# Herdr makes its home on first open; the pack goes in now so it is there when Herdr opens.
$home_ = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $env:USERPROFILE ".config\herdr-app" }
New-Item -ItemType Directory -Force $home_ | Out-Null
Write-Host "Installing DocuGate..."
npx.cmd -y https://codeload.github.com/ITK-ALLIANCE-GROUP/docugate-herdr/tar.gz/main --update
if ($LASTEXITCODE) { throw "The DocuGate install failed (see above)." }
Write-Host "Done. Open Herdr from the Start menu, press Ctrl+Shift+L until you see DocuGate, and sign in."
}
