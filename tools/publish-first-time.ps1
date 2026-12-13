# One-time setup: create the public GitHub repo, push the code, publish the site, turn on Pages.
$ErrorActionPreference = 'Stop'
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host 'Creating the GitHub repository and uploading the code...' -ForegroundColor Cyan
& $gh repo create mini-dubai --public --description 'A walkable 3D Downtown Dubai in the browser, built with three.js and OpenStreetMap' --source . --remote origin --push
if ($LASTEXITCODE -ne 0) { throw 'Creating the repository failed.' }

& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'deploy.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Deploy failed.' }

Write-Host 'Turning on GitHub Pages...' -ForegroundColor Cyan
$owner = & $gh api user --jq .login
& $gh api -X POST "repos/$owner/mini-dubai/pages" -f 'source[branch]=gh-pages' -f 'source[path]=/' | Out-Null
Write-Host ''
Write-Host "Done. The site will be live in a minute or two at: https://$($owner.ToLower()).github.io/mini-dubai/" -ForegroundColor Green
