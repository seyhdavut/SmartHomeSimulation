$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force build/core | Out-Null
$files = @(Get-ChildItem src/main/java,src/vulkan/java,legacy/src/Simulation/Weather,src/test/java -Recurse -Filter *.java | ForEach-Object {$_.FullName})
& javac --release 21 -encoding UTF-8 -cp 'lib/*' -d build/core $files
if ($LASTEXITCODE -ne 0) { throw 'Compilation failed' }
& java "--enable-native-access=ALL-UNNAMED" "-Djava.awt.headless=true" -cp 'build/core;lib/*' smarthome.CoreTest
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }