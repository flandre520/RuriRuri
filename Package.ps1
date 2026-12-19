param([string]$Compiler, [switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not $SkipBuild) {
        cargo build --release --locked
        if ($LASTEXITCODE -ne 0) { throw 'Cargo build failed' }
    }
    New-Item -ItemType Directory -Path './dist' -Force | Out-Null
    Copy-Item -LiteralPath './target/release/ruriruri-slint.exe' -Destination './RuriRuri-Slint.exe'
    Copy-Item -LiteralPath './RuriRuri-Slint.exe' -Destination './dist/RuriRuri-Slint-Portable-x64.exe'
    if (-not $Compiler) {
        $Compiler = @(
            (Get-Command makensis.exe -CommandType Application -ErrorAction SilentlyContinue).Source
            "${env:ProgramFiles(x86)}\NSIS\makensis.exe"
            "$env:ProgramFiles\NSIS\makensis.exe"
            "$PSScriptRoot\target\tools\nsis\makensis.exe"
        ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    }
    if (-not $Compiler) { throw 'Provide the NSIS 3 makensis.exe path with -Compiler.' }
    & $Compiler /INPUTCHARSET UTF8 /V2 installer.nsi
    if ($LASTEXITCODE -ne 0) { throw 'NSIS failed' }
    $stage = Join-Path $PSScriptRoot ('target/install-test-' + [Guid]::NewGuid().ToString('N'))
    $installer = Start-Process -FilePath './dist/RuriRuri-Slint-Setup-x64.exe' -WindowStyle Hidden -PassThru -ArgumentList '/S','/STAGE',"/D=$stage"
    if (-not $installer.WaitForExit(60000) -or $installer.ExitCode -ne 0) {throw 'Installer test failed'}
    $bin = Join-Path $stage 'RuriRuri-Slint.exe'
    if ((Get-FileHash -LiteralPath $bin).Hash -ne (Get-FileHash -LiteralPath './RuriRuri-Slint.exe').Hash) {throw 'Installed EXE differs'}
    $smoke=Start-Process -FilePath $bin -ArgumentList '--check-empty' -WorkingDirectory $stage -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $stage 'empty.log')
    if (-not $smoke.WaitForExit(20000) -or $smoke.ExitCode -ne 0) {throw "Empty library check failed at $stage"}
    Write-Output "Installer and first-run checks passed at $stage"
    Get-Item -LiteralPath './dist/RuriRuri-Slint-Portable-x64.exe','./dist/RuriRuri-Slint-Setup-x64.exe' | ForEach-Object {
        '{0}  {1}' -f (Get-FileHash -LiteralPath $_.FullName).Hash, $_.Name
    } | Set-Content -Encoding ascii ./dist/SHA256SUMS.txt
    Get-Content ./dist/SHA256SUMS.txt
} finally { Pop-Location }
