param([ValidateRange(1,10)][int]$Runs=3)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'RuriRuri-Slint.exe'
$out = Join-Path $PSScriptRoot ("results/" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $out | Out-Null
$library = Join-Path $env:APPDATA 'RuriRuri/library.json'
$hash = (Get-FileHash -LiteralPath $library).Hash
for($run = 1; $run -le $Runs; $run++){
    $process = Start-Process -FilePath $exe -ArgumentList '--benchmark' -WindowStyle Hidden -WorkingDirectory $out -PassThru -RedirectStandardError (Join-Path $out "stderr-$run.log")
    if (!$process.WaitForExit(90000)) {throw "Benchmark timeout on run $run"}
    if ($process.ExitCode -ne 0) {throw "Benchmark failed on run $run"}
    $name = "run-$run.csv"
    Rename-Item -LiteralPath (Join-Path $out benchmark.csv) -NewName $name
    $rows=Import-Csv -LiteralPath (Join-Path $out $name)
    if ($rows.Count -ne 23 -or $rows[19].scroll_px -ne '18000' -or $rows[21].preview_ready -ne 'true' -or [int]$rows[-1].draws -lt 20 -or [int]$rows[-1].errors -ne 0 -or ($rows | Where-Object { $_.ready -ne $_.tiles })) {throw "Incomplete render on run $run. See $out"}
    Write-Output "Run $run"
    $rows | Where-Object { $_.phase -in 'start','scroll18','idle','gif_grid','preview','return' } | Format-Table phase,private_ws_mib,ws_mib,sampled_max_private_mib,loaded,gif_frames,draws
}
if ((Get-FileHash -LiteralPath $library).Hash -ne $hash){throw 'Library changed during benchmark.'}
Write-Output "Unchanged library.json. Results in $out"
