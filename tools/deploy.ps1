# Builds the site and publishes it to GitHub Pages (the gh-pages branch of this repo's GitHub remote).
# Run from the project folder:
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\deploy.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$remote = git remote get-url origin
if (-not $remote) { throw 'No GitHub remote (origin) set up yet.' }

Write-Host 'Building the site...' -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }

# publish dist/ as the only content of the gh-pages branch
Set-Location (Join-Path $root 'dist')
New-Item -ItemType File -Force '.nojekyll' | Out-Null
if (Test-Path '.git') { Remove-Item -Recurse -Force '.git' }
git init -q -b gh-pages
git add -A
git commit -q -m 'Deploy site'
git push -f $remote gh-pages
if ($LASTEXITCODE -ne 0) { throw 'Push failed.' }
Remove-Item -Recurse -Force '.git'
Set-Location $root
Write-Host 'Published to the gh-pages branch.' -ForegroundColor Green
