$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
& "$PSScriptRoot/build-core.ps1"
New-Item -ItemType Directory -Force build/plugin,plugins | Out-Null
& javac --release 21 -encoding UTF-8 -cp build/core -d build/plugin examples/plugin/src/demo/ExampleController.java
if ($LASTEXITCODE -ne 0) {throw 'Plugin compilation failed'}
& jar --create --file plugins/example-controller.jar -C build/plugin . -C examples/plugin/resources .
if ($LASTEXITCODE -ne 0) {throw 'Plugin packaging failed'}
& java "-Djava.awt.headless=true" -cp build/core smarthome.CoreTest plugins/example-controller.jar
if ($LASTEXITCODE -ne 0) {throw 'Plugin test failed'}
