$ErrorActionPreference = "Stop"
Write-Host "CREATION STUDIO — Windows 11 x64 Setup"
Write-Host "Ensure winget packages are installed: Gyan.FFmpeg, Python.Python.3.11, OpenJS.NodeJS.LTS"
python "$PSScriptRoot\check_environment.py"
