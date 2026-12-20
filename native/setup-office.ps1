<#
  Prepare the private document-to-PDF runtime for the mail tab (2026-12-20: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘" —
  converter chosen by the user: LibreOffice). The bridge (native/topdf.mjs) converts received attachments with LibreOffice headless.
  Everything except LibreOffice itself stays in native/office-runtime/ (git-ignored), like native/ktx-runtime/:
    jre/            portable Eclipse Temurin JRE (H2Orestart is a Java extension) — system Java, PATH and registry are not changed
    profile/        LibreOffice user profile used only by the bridge, with the H2Orestart extension (HWP/HWPX import) installed in it
    H2Orestart.oxt  the extension file as downloaded (pinned SHA-256)
  LibreOffice is installed with winget when missing (per-machine MSI — Windows asks for administrator approval once). -SkipLibreOffice leaves it alone.
  -CheckOnly reports the runtime without changing anything; -Plan prints the fixed paths.
  Pinned downloads (update both version and digest together):
    Temurin JRE 21.0.13.1+2  https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse (checksum from that API)
    H2Orestart 0.9.0         https://github.com/ebandal/H2Orestart/releases/tag/v0.9.0 (no published digest — pinned from the 2026-12-20 download)
#>
[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$Plan,
  [switch]$SkipLibreOffice
)

$ErrorActionPreference = 'Stop'
if ($CheckOnly -and $Plan) { throw 'Use only one of -CheckOnly or -Plan.' }
$officeNativeDir = [IO.Path]::GetFullPath($PSScriptRoot)
$officeRuntimeDir = Join-Path $officeNativeDir 'office-runtime'
$officeJreDir = Join-Path $officeRuntimeDir 'jre'
$officeProfileDir = Join-Path $officeRuntimeDir 'profile'
$officeOxt = Join-Path $officeRuntimeDir 'H2Orestart.oxt'
# Written only after the check below passes; the bridge (native/topdf.mjs findOffice) treats the runtime as ready only when it exists,
# and takes soffice.com from it (so a LibreOffice found through the registry in a non-default folder is used too).
$officeMark = Join-Path $officeRuntimeDir 'ready.json'
$officeJreName = 'OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip'
$officeJreUrl = 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip'
$officeJreSha256 = 'e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1'
$officeOxtUrl = 'https://github.com/ebandal/H2Orestart/releases/download/v0.9.0/H2Orestart.oxt'
$officeOxtSha256 = '3d7e14753931e3d775e6b6bb2346dcf6c79386cf7eaf6360d12825cb58514708'
$officeOxtId = 'H2Orestart'

function Find-OfficeProgram {
  $dirs = [System.Collections.Generic.List[string]]::new()
  foreach ($key in @('HKLM:\SOFTWARE\LibreOffice\UNO\InstallPath', 'HKLM:\SOFTWARE\WOW6432Node\LibreOffice\UNO\InstallPath')) {
    try { $v = (Get-ItemProperty -LiteralPath $key -ErrorAction Stop).'(default)'; if ($v) { $dirs.Add([string]$v) } } catch { }
  }
  foreach ($root in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) { if ($root) { $dirs.Add((Join-Path $root 'LibreOffice\program')) } }
  foreach ($dir in ($dirs | Select-Object -Unique)) {
    $soffice = Join-Path $dir 'soffice.com'
    if (Test-Path -LiteralPath $soffice -PathType Leaf) { return [IO.Path]::GetFullPath($dir) }
  }
  return $null
}

function Get-OfficeFile([string]$Url, [string]$Target, [string]$Sha256) {
  if (Test-Path -LiteralPath $Target -PathType Leaf) {
    if ((Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash -eq $Sha256) { return }
    Remove-Item -LiteralPath $Target -Force
  }
  $part = "$Target.part"
  Invoke-WebRequest -Uri $Url -OutFile $part -UseBasicParsing
  if ((Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash -ne $Sha256) {
    Remove-Item -LiteralPath $part -Force
    throw "Download checksum mismatch: $Url"
  }
  Move-Item -LiteralPath $part -Destination $Target -Force
}

function Get-OfficeProfileUrl { return ([Uri]([IO.Path]::GetFullPath($officeProfileDir))).AbsoluteUri }

function Get-OfficeState([string]$Program) {
  $java = Join-Path $officeJreDir 'bin\java.exe'
  $state = [ordered]@{
    ok = $false
    libreOffice = $Program
    libreOfficeVersion = $null
    java = if (Test-Path -LiteralPath $java -PathType Leaf) { $officeJreDir } else { $null }
    h2orestart = $false
    profile = $officeProfileDir
    mark = Test-Path -LiteralPath $officeMark -PathType Leaf
  }
  if ($Program) {
    try { $state.libreOfficeVersion = (Get-Item -LiteralPath (Join-Path $Program 'soffice.exe')).VersionInfo.ProductVersion } catch { }
  }
  if ($Program -and $state.java -and (Test-Path -LiteralPath $officeProfileDir)) {
    $env:JAVA_HOME = $officeJreDir
    $listed = & (Join-Path $Program 'unopkg.com') list "-env:UserInstallation=$(Get-OfficeProfileUrl)" 2>$null | Out-String
    $state.h2orestart = $listed -match [regex]::Escape($officeOxtId)
  }
  $state.ok = [bool]($state.libreOffice -and $state.java -and $state.h2orestart)
  return $state
}

if ($Plan) {
  [ordered]@{ runtime = $officeRuntimeDir; jre = $officeJreDir; profile = $officeProfileDir; oxt = $officeOxt; libreOffice = (Find-OfficeProgram) } | ConvertTo-Json
  return
}

$program = Find-OfficeProgram
if ($CheckOnly) {
  Get-OfficeState $program | ConvertTo-Json
  return
}

if (-not $program) {
  if ($SkipLibreOffice) { throw 'LibreOffice is not installed. Run without -SkipLibreOffice or install it: winget install TheDocumentFoundation.LibreOffice' }
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw 'LibreOffice is not installed and winget is missing. Install LibreOffice from https://www.libreoffice.org/ and run this again.' }
  Write-Host 'Installing LibreOffice with winget (Windows may ask for administrator approval)...'
  & winget install --id TheDocumentFoundation.LibreOffice --exact --silent --accept-package-agreements --accept-source-agreements
  $program = Find-OfficeProgram
  if (-not $program) { throw 'LibreOffice installation did not finish. Install it and run this again.' }
}

New-Item -ItemType Directory -Force -Path $officeRuntimeDir | Out-Null

if (-not (Test-Path -LiteralPath (Join-Path $officeJreDir 'bin\java.exe') -PathType Leaf)) {
  $zip = Join-Path $officeRuntimeDir $officeJreName
  Get-OfficeFile $officeJreUrl $zip $officeJreSha256
  $unpack = Join-Path $officeRuntimeDir 'jre.unpack'
  if (Test-Path -LiteralPath $unpack) { Remove-Item -LiteralPath $unpack -Recurse -Force }
  Expand-Archive -LiteralPath $zip -DestinationPath $unpack
  $inner = Get-ChildItem -LiteralPath $unpack -Directory | Select-Object -First 1
  if (-not $inner -or -not (Test-Path -LiteralPath (Join-Path $inner.FullName 'bin\java.exe'))) { throw 'The JRE archive did not contain bin\java.exe.' }
  if (Test-Path -LiteralPath $officeJreDir) { Remove-Item -LiteralPath $officeJreDir -Recurse -Force }
  Move-Item -LiteralPath $inner.FullName -Destination $officeJreDir
  Remove-Item -LiteralPath $unpack -Recurse -Force
  Remove-Item -LiteralPath $zip -Force
}

Get-OfficeFile $officeOxtUrl $officeOxt $officeOxtSha256
New-Item -ItemType Directory -Force -Path $officeProfileDir | Out-Null
$env:JAVA_HOME = $officeJreDir
& (Join-Path $program 'unopkg.com') add --suppress-license --force "-env:UserInstallation=$(Get-OfficeProfileUrl)" $officeOxt
if ($LASTEXITCODE -ne 0) { throw "Installing H2Orestart into the bridge profile failed (exit $LASTEXITCODE)." }

$state = Get-OfficeState $program
if ($state.ok) {
  $mark = [ordered]@{ soffice = (Join-Path $program 'soffice.com'); h2orestart = $officeOxtSha256; at = (Get-Date).ToString('o') } | ConvertTo-Json
  [IO.File]::WriteAllText($officeMark, $mark, (New-Object Text.UTF8Encoding $false))
  $state.mark = $true
} elseif (Test-Path -LiteralPath $officeMark) {
  Remove-Item -LiteralPath $officeMark -Force
  $state.mark = $false
}
$state | ConvertTo-Json
if (-not $state.ok) { exit 1 }
