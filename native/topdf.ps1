# 워드 문서들을 이 PC 의 Word 로 PDF 로 바꾼다 — native/topdf.mjs 가 부른다(2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,").
# Word 하나로 여러 파일을 차례로 바꾼다. 읽기 전용·숨긴 창으로 열고 경고 창은 띄우지 않는다.
#
# Word 를 얻는 차례 — 자동화로 띄우는 길(/Automation)이 망가진 PC 가 있다(2026-12-16 이 PC: 0x80080005 · 0x8000FFFF · Documents 가 null):
#   1) 이미 열린 Word 가 있으면 빌린다(그 사람의 문서는 건드리지 않고, 우리가 연 파일만 닫는다. 끝나도 Word 는 그대로).
#   2) 자동화로 띄워 본다 — 문서 목록을 정말 돌려주는지까지 본다.
#   3) 보통 실행(winword /q /n, 최소화)으로 띄우고 붙는다.
# 2)·3)으로 띄운 Word 는 끝나면 닫는다(남으면 그 프로세스만 끈다). 사람이 연 Word 는 끄지 않는다.
# 입력: -Jobs  [{ "name", "in", "out" }] 의 JSON 파일(UTF-8)
# 출력: -Result [{ "name", "ok", "error"? }] 의 JSON 파일(UTF-8) — Word 를 얻지 못하면 [{ "ok": false, "error" }] 하나.
param(
  [Parameter(Mandatory = $true)][string]$Jobs,
  [Parameter(Mandatory = $true)][string]$Result
)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$list = [System.IO.File]::ReadAllText($Jobs, $utf8) | ConvertFrom-Json
$results = New-Object System.Collections.ArrayList
$started = Get-Date
$before = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$missing = [System.Reflection.Missing]::Value

# Word 가 정말 일하는가 — 문서 목록을 돌려주고 버전을 읽을 수 있어야 한다(망가진 자동화 Word 는 null 을 준다).
function Test-Word($w) {
  if ($null -eq $w) { return $false }
  try { $d = $w.Documents; if ($null -eq $d) { return $false }; [void]$d.Count; return [bool]$w.Version } catch { return $false }
}
function Get-RunningWord {
  try { return [System.Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application') } catch { return $null }
}

$word = $null; $borrowed = $false; $launched = $null; $alerts = $null; $why = @()
try {
  # 1) 열린 Word
  if ($before.Count) {
    $w = Get-RunningWord
    if (Test-Word $w) { $word = $w; $borrowed = $true } else { $why += '열린 Word 에 붙지 못함' }
  }
  # 2) 자동화
  if (-not $word) {
    try {
      $w = New-Object -ComObject Word.Application
      for ($i = 0; $i -lt 10 -and -not (Test-Word $w); $i++) { Start-Sleep -Seconds 1 }
      if (Test-Word $w) { $word = $w } else { $why += '자동화 Word 가 응답하지 않음'; try { $w.Quit(0) } catch { } }
    } catch { $why += ('자동화 Word 를 띄우지 못함(' + ('0x{0:X8}' -f $_.Exception.HResult) + ')') }
  }
  # 3) 보통 실행
  if (-not $word) {
    $launched = Start-Process -FilePath 'winword.exe' -ArgumentList '/q', '/n' -WindowStyle Minimized -PassThru
    for ($i = 0; $i -lt 60 -and -not $word; $i++) {
      Start-Sleep -Seconds 1
      $w = Get-RunningWord
      if (Test-Word $w) { $word = $w }
    }
    if (-not $word) { $why += '보통 실행한 Word 에도 붙지 못함' }
  }
  if (-not $word) { throw ('이 PC 의 Word 를 쓸 수 없습니다 — ' + ($why -join ' · ')) }
  try { $alerts = $word.DisplayAlerts; $word.DisplayAlerts = 0 } catch { }
  foreach ($job in @($list)) {
    $doc = $null
    try {
      # FileName, ConfirmConversions, ReadOnly, AddToRecentFiles, PasswordDocument, PasswordTemplate, Revert,
      # WritePasswordDocument, WritePasswordTemplate, Format, Encoding, Visible, OpenAndRepair, DocumentDirection, NoEncodingDialog
      $doc = $word.Documents.Open([string]$job.in, $false, $true, $false, $missing, $missing, $missing, $missing, $missing, $missing, $missing, $false, $missing, $missing, $true)
      if ($null -eq $doc -and $word.ProtectedViewWindows.Count -gt 0) { $doc = $word.ProtectedViewWindows.Item($word.ProtectedViewWindows.Count).Edit() }
      if ($null -eq $doc) { throw 'Word 가 문서를 열지 못했습니다' }
      # 17 = wdExportFormatPDF
      $doc.ExportAsFixedFormat([string]$job.out, 17)
      [void]$results.Add(@{ name = [string]$job.name; ok = $true })
    } catch {
      [void]$results.Add(@{ name = [string]$job.name; ok = $false; error = $_.Exception.Message })
    } finally {
      if ($doc) {
        try { $doc.Close(0) } catch { }
        try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($doc) } catch { }
      }
    }
  }
} catch {
  $results = New-Object System.Collections.ArrayList
  [void]$results.Add(@{ ok = $false; error = $_.Exception.Message })
} finally {
  if ($word) {
    if ($borrowed) { if ($null -ne $alerts) { try { $word.DisplayAlerts = $alerts } catch { } } }
    else { try { $word.Quit(0) } catch { } }
    try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) } catch { }
  }
  Start-Sleep -Milliseconds 800
  # 이 실행이 띄운 Word 가 남았으면 그것만 끈다(자동화로 뜬 것 · 보통 실행한 것).
  Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE'" -ErrorAction SilentlyContinue |
    Where-Object { $before -notcontains $_.ProcessId -and $_.CreationDate -ge $started.AddSeconds(-2) -and ($_.CommandLine -match '/Automation' -or ($launched -and $_.ProcessId -eq $launched.Id)) } |
    ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { } }
}
[System.IO.File]::WriteAllText($Result, (ConvertTo-Json -InputObject @($results) -Compress -Depth 3), $utf8)
