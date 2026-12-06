$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force out | Out-Null
$files = @(Get-ChildItem src -Recurse -Filter *.java | ForEach-Object { $_.FullName })
& javac --release 21 -encoding UTF-8 -d out $files
if ($LASTEXITCODE -ne 0) { throw 'Compilation failed' }
& java -cp out Main.Main