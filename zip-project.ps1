<#
.SYNOPSIS
  Nén toàn bộ dự án hrmgo thành một file .zip, bỏ qua mọi thứ nằm trong .gitignore.

.DESCRIPTION
  Dùng chính danh sách file của git (đã tính các .gitignore lồng nhau như web/.gitignore và web-remote/.gitignore,
  .gitignore của thư mục cha, .git/info/exclude và file ignore toàn cục) nên kết quả đúng với những gì git sẽ commit:
  không có node_modules, .next, bản build, hrmgo.exe, hrmgo.db, data/, *.key, *.tsbuildinfo...
  Chạy được cả khi chưa commit (file mới chưa add vẫn được tính).

  Lưới an toàn: file env thật (.env, .env.local, .env.production... trừ các file mẫu .example/.sample/.template)
  luôn bị bỏ khỏi gói và script in cảnh báo, kể cả khi .gitignore chưa loại chúng, để zip có thể chia sẻ mà không rò
  cookie HRM, token Telegram hay khoá mã hoá.

  Yêu cầu: đã cài git và thư mục nằm trong một git repo.

.PARAMETER Source
  Thư mục cần nén. Mặc định là thư mục chứa script này (gốc dự án hrmgo). Có thể trỏ vào thư mục con,
  ví dụ chỉ phần Vercel: -Source web-remote

.PARAMETER Output
  Đường dẫn file zip. Mặc định: <thư mục cha của Source>\<tên thư mục>-yyyyMMdd-HHmmss.zip

.PARAMETER NoRootFolder
  Mặc định mọi file nằm trong một thư mục gốc mang tên thư mục nguồn (giải nén không làm rơi vãi file ra ngoài).
  Thêm cờ này để file nằm thẳng ở gốc zip.

.PARAMETER List
  Chỉ in danh sách file sẽ được nén, không tạo zip.

.EXAMPLE
  .\zip-project.ps1
.EXAMPLE
  .\zip-project.ps1 -Output C:\Temp\hrmgo.zip
.EXAMPLE
  .\zip-project.ps1 -List
.EXAMPLE
  .\zip-project.ps1 -Source web-remote
#>
[CmdletBinding()]
param(
  [string]$Source,
  [string]$Output,
  [switch]$NoRootFolder,
  [switch]$List
)

$ErrorActionPreference = 'Stop'

# Mặc định nén thư mục chứa script này. Gán trong thân script vì $PSScriptRoot chưa dùng được làm giá trị mặc định ở Windows PowerShell 5.1.
if (-not $Source) {
  $Source = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
}
# git in đường dẫn dạng UTF-8; không đặt thì Windows PowerShell 5.1 đọc sai tên file có dấu.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw 'Không tìm thấy git. Cài git (https://git-scm.com) rồi chạy lại: script dùng git để biết file nào bị .gitignore loại.'
}
if (-not (Test-Path -LiteralPath $Source -PathType Container)) { throw "Không có thư mục nguồn: $Source" }
$Source = (Resolve-Path -LiteralPath $Source).ProviderPath.TrimEnd('\', '/')

# Windows PowerShell 5.1 biến stderr của git thành lỗi dừng script khi $ErrorActionPreference = 'Stop', nên tắt tạm để tự báo lỗi bằng tiếng Việt.
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& git -C $Source rev-parse --is-inside-work-tree 2>$null | Out-Null
$insideGit = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEap
if (-not $insideGit) {
  throw "$Source không nằm trong một git repo. Chạy 'git init' ở thư mục dự án (không cần commit) rồi thử lại."
}

# -c: file đã theo dõi, -o: file mới chưa theo dõi, --exclude-standard: áp dụng .gitignore. -z: ngắt bằng NUL, an toàn với tên lạ.
$raw = (& git -C $Source ls-files -co --exclude-standard -z) -join ''
if ($LASTEXITCODE -ne 0) { throw 'git ls-files báo lỗi.' }
$names = $raw.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries) | Sort-Object -Unique

if (-not $Output) {
  $parent = Split-Path -Parent $Source
  $Output = Join-Path $parent ('{0}-{1:yyyyMMdd-HHmmss}.zip' -f (Split-Path -Leaf $Source), (Get-Date))
}
$Output = [IO.Path]::GetFullPath($Output)

# File đã theo dõi nhưng bị xoá khỏi đĩa, hoặc chính file zip đầu ra (nếu nằm trong thư mục nguồn) thì bỏ qua.
$files = foreach ($n in $names) {
  $full = Join-Path $Source $n
  if ((Test-Path -LiteralPath $full -PathType Leaf) -and ([IO.Path]::GetFullPath($full) -ne $Output)) {
    [pscustomobject]@{ Name = $n; Full = $full }
  }
}
$files = @($files)

# File env thật có thể chứa bí mật: không bao giờ đưa vào gói. File mẫu (.env.example...) vẫn được nén.
$isSecretEnv = { param($n) ($n -match '(^|/)\.env(\.[^/]*)?$') -and ($n -notmatch '\.(example|sample|template)$') }
$secret = @($files | Where-Object { & $isSecretEnv $_.Name })
if ($secret.Count -gt 0) {
  $files = @($files | Where-Object { -not (& $isSecretEnv $_.Name) })
  Write-Warning ("Đã BỎ {0} file env có thể chứa bí mật: {1}. Chúng chưa nằm trong .gitignore; nên thêm vào để git cũng không commit nhầm." -f $secret.Count, (($secret | ForEach-Object Name) -join ', '))
}
if ($files.Count -eq 0) { throw 'Không có file nào để nén.' }

if ($List) {
  $files | ForEach-Object { $_.Name }
  Write-Host ("{0} file." -f $files.Count)
  return
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$outDir = Split-Path -Parent $Output
if ($outDir -and -not (Test-Path -LiteralPath $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
if (Test-Path -LiteralPath $Output) { Remove-Item -LiteralPath $Output -Force }

$root = if ($NoRootFolder) { '' } else { (Split-Path -Leaf $Source) + '/' }
$zip = [IO.Compression.ZipFile]::Open($Output, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($f in $files) {
    # Tên entry dùng dấu / theo chuẩn zip để giải nén đúng trên Linux và macOS.
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.Full, ($root + $f.Name), [IO.Compression.CompressionLevel]::Optimal)
  }
} catch {
  $zip.Dispose()
  Remove-Item -LiteralPath $Output -Force -ErrorAction SilentlyContinue
  throw
}
$zip.Dispose()

$size = (Get-Item -LiteralPath $Output).Length
Write-Host ('Đã nén {0} file ({1:N1} KB) vào:' -f $files.Count, ($size / 1KB))
Write-Host "  $Output"