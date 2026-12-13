# Builds Leafmark for Windows. Run from PowerShell with the .NET 10 SDK installed:
#
#   ./windows/build.ps1                    builds windows/out/x64/Leafmark.exe
#   ./windows/build.ps1 -Arch arm64        builds for Windows on Arm
#   ./windows/build.ps1 -Version 1.2.0     sets the version shown in the app
#   ./windows/build.ps1 -Zip               also makes dist/Leafmark-<version>-windows-<arch>.zip
#   ./windows/build.ps1 -Run               builds, then starts it
#
# The result is self-contained: people don't need to install .NET. Keep the web folder next to Leafmark.exe.
param(
    [string]$Arch = "x64",
    [string]$Version = "",
    [switch]$Zip,
    [switch]$Run
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not $Version) {
    $Version = ([xml](Get-Content "Directory.Build.props")).Project.PropertyGroup.Version | Where-Object { $_ } | Select-Object -First 1
}
$out = Join-Path $PSScriptRoot "out\$Arch"
Write-Host "▸ Building Leafmark $Version for $Arch…"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }

dotnet publish Leafmark/Leafmark.csproj -c Release -r "win-$Arch" --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true `
  -p:DebugType=none "-p:Version=$Version" -o $out
if ($LASTEXITCODE -ne 0) { throw "The build failed." }

foreach ($file in "Leafmark.exe", "web\index.html", "web\app.js", "web\preview\index.html", "web\preview\leafmark.js", "web\preview\vendor\mermaid.min.js") {
    if (-not (Test-Path (Join-Path $out $file))) { throw "The build is missing $file." }
}
Get-ChildItem $out -Include *.pdb -Recurse | Remove-Item -Force
Write-Host "✓ Built windows\out\$Arch\Leafmark.exe"

if ($Zip) {
    $dist = Join-Path (Split-Path $PSScriptRoot -Parent) "dist"
    New-Item -ItemType Directory -Force -Path $dist | Out-Null
    $staging = Join-Path $env:TEMP "Leafmark-zip-$Arch"
    if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
    New-Item -ItemType Directory -Force -Path (Join-Path $staging "Leafmark") | Out-Null
    Copy-Item (Join-Path $out "*") (Join-Path $staging "Leafmark") -Recurse
    $zipPath = Join-Path $dist "Leafmark-$Version-windows-$Arch.zip"
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Compress-Archive -Path (Join-Path $staging "Leafmark") -DestinationPath $zipPath
    Write-Host "✓ Packaged $zipPath"
}

if ($Run) { Start-Process (Join-Path $out "Leafmark.exe") }
