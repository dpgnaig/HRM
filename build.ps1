<#
.SYNOPSIS
    Build gộp cho hrmgo: giao diện web (React) rồi binary Go cho Windows và/hoặc Linux.

.DESCRIPTION
    Giao diện web được nhúng vào binary, nên luôn build giao diện trước (trừ khi dùng -SkipWeb).
    Windows ra hrmgo.exe ở thư mục gốc. Linux ra dist\linux-<arch> gồm hrmgo, hrmgo.service, install.sh.

.EXAMPLE
    .\build.ps1                       # giao diện + hrmgo.exe
    .\build.ps1 -Run                  # build rồi chạy, mở http://127.0.0.1:8080
    .\build.ps1 -Check                # chạy vet, test, tsc, lint trước khi build
    .\build.ps1 -Target linux         # dist\linux-amd64
    .\build.ps1 -Target all -Arch arm64
    .\build.ps1 -SkipWeb              # dùng lại giao diện đã build
    .\build.ps1 -Run -RunArgs '-addr','0.0.0.0:8080','-data','D:\hrmgo-data'
#>
[CmdletBinding()]
param(
    # Hệ điều hành đích.
    [ValidateSet('windows', 'linux', 'all')][string]$Target = 'windows',
    # Kiến trúc CPU.
    [ValidateSet('amd64', 'arm64')][string]$Arch = 'amd64',
    # Chạy go vet, go test, tsc và lint trước khi build. Có lỗi thì dừng.
    [switch]$Check,
    # Bỏ qua bước build giao diện, dùng bản đã có trong internal\webui\dist.
    [switch]$SkipWeb,
    # Sau khi build Windows thì chạy luôn hrmgo.exe (tự tắt bản đang chạy).
    [switch]$Run,
    # Tắt hrmgo.exe đang chạy từ thư mục này để ghi đè file.
    [switch]$Stop,
    # Tham số truyền cho hrmgo.exe khi dùng -Run, ví dụ '-addr','0.0.0.0:8080'.
    [string[]]$RunArgs = @()
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$total = [Diagnostics.Stopwatch]::StartNew()

# Chạy một lệnh ngoài (npm, go...) và kiểm tra mã thoát. Lệnh ghi cảnh báo ra stderr (npm hay làm vậy)
# không bị coi là lỗi; chỉ mã thoát khác 0 mới dừng script.
function Exec([string]$what, [scriptblock]$cmd) {
    Write-Host "==> $what" -ForegroundColor Cyan
    $t = [Diagnostics.Stopwatch]::StartNew()
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $lines = New-Object System.Collections.Generic.List[string]
    try {
        $global:LASTEXITCODE = 0
        & $cmd 2>&1 | ForEach-Object { $s = "$_"; $lines.Add($s); Write-Host "    $s" -ForegroundColor DarkGray }
        if ($LASTEXITCODE -ne 0) { throw "$what thất bại (mã $LASTEXITCODE)`n$($lines -join "`n")" }
    } finally { $ErrorActionPreference = $prev }
    Write-Host ('    xong sau {0:N1}s' -f $t.Elapsed.TotalSeconds) -ForegroundColor Green
}

function Test-Tool([string]$name, [string]$hint) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) { throw "Không tìm thấy '$name'. $hint" }
}

function Install-WebDeps {
    # Cài lại khi chưa có node_modules hoặc package-lock.json mới hơn lần cài gần nhất (ví dụ vừa thêm thư viện).
    $mark = 'node_modules\.package-lock.json'
    $stale = -not (Test-Path $mark) -or (Get-Item $mark).LastWriteTime -lt (Get-Item package-lock.json).LastWriteTime
    if ($stale) { Exec 'npm ci (cài thư viện giao diện)' { npm ci } }
}

function Build-Web {
    if ($SkipWeb) {
        if (-not (Test-Path internal\webui\dist\index.html)) { throw 'Chưa có giao diện đã build, bỏ -SkipWeb để build.' }
        Write-Host '==> Bỏ qua build giao diện (-SkipWeb)' -ForegroundColor Yellow
        return
    }
    Test-Tool npm 'Cài Node.js 22 trở lên.'
    Push-Location web
    try {
        Install-WebDeps
        Exec 'build giao diện (npm run build)' { npm run build }
    } finally { Pop-Location }
}

function Invoke-Checks {
    Exec 'go vet' { go vet ./... }
    Exec 'go test' { go test ./... }
    Push-Location web
    try {
        Install-WebDeps
        Exec 'tsc (kiểm tra kiểu)' { npx tsc -b }
        Exec 'lint giao diện' { npm run lint }
    } finally { Pop-Location }
}

# Build binary Go. CGO tắt nên build chéo sang Linux không cần trình biên dịch C.
# timetzdata nhúng dữ liệu múi giờ, không phụ thuộc hệ điều hành. Go đôi khi bị phần mềm diệt virus
# khoá file tạm ("being used by another process"), nên thử lại vài lần.
function Build-Go([string]$os, [string]$arch, [string]$out) {
    $env:GOOS = $os; $env:GOARCH = $arch; $env:CGO_ENABLED = '0'
    try {
        for ($i = 1; $i -le 3; $i++) {
            try {
                Exec "go build ($os/$arch)" { go build -trimpath -tags timetzdata -ldflags '-s -w' -o $out ./cmd/hrmgo }
                return
            } catch {
                if ($i -eq 3 -or "$_" -notmatch 'being used by another process') { throw }
                Write-Host '    file tạm bị khoá, thử lại sau 3 giây...' -ForegroundColor Yellow
                Start-Sleep -Seconds 3
            }
        }
    } finally {
        Remove-Item Env:GOOS, Env:GOARCH, Env:CGO_ENABLED -ErrorAction SilentlyContinue
    }
}

function Stop-Running([string]$exe) {
    $procs = @(Get-Process hrmgo -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
    if ($procs.Count -eq 0) { return }
    if (-not ($Stop -or $Run)) {
        throw "hrmgo.exe đang chạy (PID $($procs.Id -join ', ')) nên không ghi đè được. Tắt nó, hoặc chạy lại với -Stop (hay -Run)."
    }
    Write-Host "==> Tắt hrmgo.exe đang chạy (PID $($procs.Id -join ', '))" -ForegroundColor Yellow
    $procs | Stop-Process -Force
    $procs | ForEach-Object { $_.WaitForExit(5000) | Out-Null }
}

function Show-Size([string]$path) {
    $kb = [math]::Round((Get-Item $path).Length / 1KB)
    Write-Host ("    {0}  ({1:N0} KB)" -f $path, $kb) -ForegroundColor Green
}

Test-Tool go 'Cài Go (xem go.mod để biết phiên bản).'
if ($Run -and $Target -eq 'linux') { throw '-Run chỉ dùng được khi build Windows.' }

if ($Check) { Invoke-Checks }
Build-Web

$built = @()
if ($Target -in 'windows', 'all') {
    $exe = Join-Path $PSScriptRoot 'hrmgo.exe'
    Stop-Running $exe
    Build-Go 'windows' $Arch 'hrmgo.exe'
    $built += 'hrmgo.exe'
}
if ($Target -in 'linux', 'all') {
    $out = "dist\linux-$Arch"
    New-Item -ItemType Directory -Force $out | Out-Null
    Build-Go 'linux' $Arch "$out\hrmgo"
    Copy-Item deploy\hrmgo.service, deploy\install.sh $out -Force
    # install.sh phải dùng LF để chạy được trên Linux.
    $sh = Join-Path $PSScriptRoot "$out\install.sh"
    [IO.File]::WriteAllText($sh, ([IO.File]::ReadAllText($sh) -replace "`r`n", "`n"))
    $built += "$out\hrmgo", "$out\hrmgo.service", "$out\install.sh"
}

Write-Host ''
Write-Host ('Hoàn tất sau {0:N1}s:' -f $total.Elapsed.TotalSeconds) -ForegroundColor Green
$built | ForEach-Object { Show-Size $_ }
if ($Target -in 'linux', 'all') { Write-Host "Triển khai Linux: chép thư mục $out lên server rồi chạy 'sudo ./install.sh'." }

if ($Run) {
    Write-Host ''
    Write-Host ('==> Chạy: .\hrmgo.exe ' + ($RunArgs -join ' ') + '   (Ctrl+C để dừng)') -ForegroundColor Cyan
    if ($RunArgs.Count -eq 0) { Write-Host '    Mở http://127.0.0.1:8080' -ForegroundColor Cyan }
    & (Join-Path $PSScriptRoot 'hrmgo.exe') @RunArgs
}
