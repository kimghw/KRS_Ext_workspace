<#
  기존 로컬 브릿지를 등록하고 KTX 실행 환경과 메일 첨부의 PDF 변환 환경(LibreOffice — setup-office.ps1)을 준비한다.
  KTX·PDF 변환 설치 실패는 기존 등록에 영향을 주지 않는다. PDF 변환 환경이 없는 PC 는 메일 탭이 예전처럼(원본 미리보기·원본 ZIP) 동작한다.
  -WithMcp 를 주면 메일·Teams·OneNote 가 쓰는 MCP 서버(KR_MS365_mcp — 깃 정보는 mcp-server.json)까지 받아 설치한다(mcpserver.mjs install).
  주지 않아도 나중에 패널의 설정 → 연결 → MCP 서버에서 설치할 수 있다.

  크롬과 엣지는 매니페스트 형식과 origin(chrome-extension://…)이 같고 레지스트리 키만 다르다.
  같은 폴더에서 불러오면 확장 ID 도 같으므로 매니페스트 하나를 두 키에 같이 건다.
  설치되지 않은 브라우저의 키는 놀 뿐 해가 없다 — 그래서 묻지 않고 둘 다 등록한다.

  사용법:
    1) chrome://extensions 또는 edge://extensions 에서 이 확장의 ID 를 복사한다
    2) powershell -ExecutionPolicy Bypass -File install.ps1 -ExtensionId <붙여넣기>
#>
param(
  [Parameter(Mandatory = $true)][string]$ExtensionId,
  [switch]$SkipKtx,
  [switch]$SkipOffice,
  [switch]$WithMcp
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$hostName = 'com.krs.meetingroom'
$batPath = Join-Path $here 'claude-bridge.bat'

if ($ExtensionId -cnotmatch '^[a-p]{32}$') { throw "확장 ID 모양이 아닙니다 (a~p 32글자): $ExtensionId" }
if (-not (Test-Path $batPath)) { throw "claude-bridge.bat 을 찾을 수 없습니다: $batPath" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'node 가 PATH 에 없습니다.' }
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  Write-Warning 'claude CLI 가 PATH 에 없습니다. KTX 조회에는 필요하지 않으며, Claude 기능은 CLI 설치 후 사용할 수 있습니다.'
}

$manifest = [ordered]@{
  name           = $hostName
  description    = 'KRS WORKSPACE - 로컬 Claude CLI 다리'
  path           = $batPath
  type           = 'stdio'
  allowed_origins = @("chrome-extension://$ExtensionId/")
}

$manifestPath = Join-Path $here "$hostName.json"
$json = $manifest | ConvertTo-Json -Depth 4
# 내용이 같으면 다시 쓰지 않는다 — 파일 시각이 "등록이 바뀐 때" 로 남아야 재시작 판단에 쓸 수 있다.
$old = if (Test-Path $manifestPath) { [System.IO.File]::ReadAllText($manifestPath, [System.Text.Encoding]::UTF8) } else { '' }
$changed = ($old -ne $json)
if ($changed) { [System.IO.File]::WriteAllText($manifestPath, $json, (New-Object System.Text.UTF8Encoding($false))) }

# 브라우저마다 읽는 키가 다르다. 매니페스트는 하나, 키는 둘.
$targets = @(
  @{ Label = '크롬'; Exe = 'chrome.exe'; Key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName" }
  @{ Label = '엣지'; Exe = 'msedge.exe'; Key = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$hostName" }
)

# 설치 여부는 안내에만 쓴다. 안 깔렸어도 키는 건다 — 나중에 깔면 그대로 먹는다.
function Test-Installed([string]$Exe) {
  foreach ($hive in 'HKLM:', 'HKCU:') {
    try {
      $p = (Get-ItemProperty "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$Exe" -ErrorAction Stop).'(default)'
      if ($p -and (Test-Path $p)) { return $true }
    } catch { }
  }
  $false
}

$lines = @()
$anyBumped = $false
foreach ($t in $targets) {
  $isNew = -not (Test-Path $t.Key)
  if ($isNew) { New-Item -Path $t.Key -Force | Out-Null }
  $prev = if ($isNew) { $null } else { (Get-ItemProperty $t.Key).'(default)' }
  if ($isNew -or ($prev -ne $manifestPath)) { Set-ItemProperty -Path $t.Key -Name '(default)' -Value $manifestPath }
  # 등록이 실제로 바뀐 때만 시각을 남긴다. 브라우저 본체가 이보다 먼저 떴으면 다시 떠야 한다.
  # 크로미엄은 키의 기본값만 읽으므로 값을 하나 더 두어도 무해하다.
  $bumped = $isNew -or ($prev -ne $manifestPath) -or $changed
  if ($bumped) { Set-ItemProperty -Path $t.Key -Name 'RegisteredAt' -Value (Get-Date).ToString('o'); $anyBumped = $true }
  $state = if ($bumped) { '새로 등록' } else { '이미 같은 등록' }
  $note = if (Test-Installed $t.Exe) { '' } else { ' (설치 안 된 것으로 보임 — 키만 걸어 둠)' }
  $lines += "  $($t.Label)     : $state$note  $($t.Key)"
}

Write-Host ''
Write-Host '등록 완료' -ForegroundColor Green
Write-Host "  호스트   : $hostName"
Write-Host "  매니페스트: $manifestPath"
Write-Host "  확장 ID  : $ExtensionId"
foreach ($l in $lines) { Write-Host $l }
Write-Host ''
if ($anyBumped) {
  Write-Host '새로 등록된 브라우저는 완전히 종료했다가 다시 열어야 적용됩니다.' -ForegroundColor Yellow
  Write-Host '엣지는 창을 다 닫아도 시작 부스트로 msedge.exe 가 남습니다 — 작업 관리자에 없어야 다시 뜬 것입니다.'
} else {
  Write-Host '등록이 바뀌지 않았으므로 브라우저를 다시 열 필요는 없습니다.'
}

# KTX는 선택 기능이다. 먼저 기존 브릿지 등록을 마친 뒤 전용 Python을 준비한다.
# 다운로드·의존성 설치 실패 때문에 Claude/OCR 등 기존 기능의 설치까지 실패시키지 않는다.
if ($SkipKtx) {
  Write-Host 'KTX 실행 환경 설치를 건너뛰었습니다 (-SkipKtx). 기존 브릿지 등록은 완료되었습니다.'
} else {
  try {
    & (Join-Path $here 'setup-ktx.ps1')
  } catch {
    Write-Warning "KTX 실행 환경 설치 실패: $($_.Exception.Message)"
    Write-Warning '기존 브릿지 등록은 완료되었습니다. 기존 기능은 계속 사용할 수 있으며 KTX 설치만 다시 실행하면 됩니다.'
    Write-Host '  powershell -ExecutionPolicy Bypass -File native/setup-ktx.ps1'
  }
}

# 메일 첨부의 PDF 변환(2026-12-20 사용자 지정: "브릿지 … 설치할때 같이 설치하게 해주던지")도 선택 기능이다 — LibreOffice(없으면 winget 으로, 관리자 승인 한 번)와
# 다리 전용 Java·H2Orestart(native/office-runtime/)를 준비한다. 실패하거나 건너뛰면 메일 탭은 예전처럼 원본으로 미리 보고 ZIP 에 원본을 담는다.
if ($SkipOffice) {
  Write-Host 'PDF 변환 환경 설치를 건너뛰었습니다 (-SkipOffice). 메일 탭은 원본으로 미리 보고 ZIP 에 원본을 담습니다.'
} else {
  try {
    & (Join-Path $here 'setup-office.ps1')
  } catch {
    Write-Warning "PDF 변환 환경 설치 실패: $($_.Exception.Message)"
    Write-Warning '기존 브릿지 등록은 완료되었습니다. 메일 탭은 원본으로 미리 보고 ZIP 에 원본을 담으며, PDF 변환만 다시 설치하면 됩니다.'
    Write-Host '  powershell -ExecutionPolicy Bypass -File native/setup-office.ps1'
  }
}

# MCP 서버(2026-12-25 사용자 지정: "mcp 서버 깃 정보를 이 프로젝트 브릿지에 두고 … 설치할 수 있게 해줘")는 Azure 앱 값이 있어야 쓰는 선택 기능이라
# 달라고 할 때만(-WithMcp) 여기서 받는다. 보통은 패널의 설정 → 연결 → MCP 서버의 ‘설치’ 로 한다 — 같은 일을 한다(native/mcpserver.mjs).
if ($WithMcp) {
  try {
    & node (Join-Path $here 'mcpserver.mjs') install
    if ($LASTEXITCODE -ne 0) { throw "mcpserver.mjs install 종료 코드 $LASTEXITCODE" }
  } catch {
    Write-Warning "MCP 서버 설치 실패: $($_.Exception.Message)"
    Write-Warning '기존 브릿지 등록은 완료되었습니다. MCP 서버만 다시 설치하면 됩니다.'
    Write-Host '  node native/mcpserver.mjs install'
  }
} else {
  Write-Host 'MCP 서버(메일·Teams·OneNote)는 패널의 설정 → 연결 → MCP 서버에서 설치합니다 (또는 node native/mcpserver.mjs install).'
}
