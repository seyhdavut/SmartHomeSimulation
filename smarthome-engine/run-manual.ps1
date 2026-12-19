$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if (-not $env:VULKAN_SDK) {$env:VULKAN_SDK='D:\VULKAN_SDK_1.4.363.1'}
$env:Path="$env:VULKAN_SDK\Bin;$env:Path"
$required=@('lwjgl-3.3.6.jar','lwjgl-3.3.6-natives-windows.jar','lwjgl-vulkan-3.3.6.jar','sqlite-jdbc-3.49.1.0.jar','slf4j-api-2.0.17.jar','slf4j-simple-2.0.17.jar','gson-2.11.0.jar','error_prone_annotations-2.27.0.jar')
foreach($name in $required){if(!(Test-Path "lib/$name")){throw "Missing lib/$name; see lib/README.txt"}}
New-Item -ItemType Directory -Force build/manual,build/shaders | Out-Null
& "$env:VULKAN_SDK\Bin\glslc.exe" --target-env=vulkan1.3 --target-spv=spv1.3 -O shaders/room.comp -o build/shaders/room.comp.spv
if($LASTEXITCODE -ne 0){throw 'Shader compilation failed'}
& "$env:VULKAN_SDK\Bin\spirv-val.exe" --target-env vulkan1.3 build/shaders/room.comp.spv
if($LASTEXITCODE -ne 0){throw 'Shader validation failed'}
$files=@(Get-ChildItem src/main/java,src/vulkan/java,legacy/src/Simulation/Weather,src/test/java -Recurse -Filter *.java | ForEach-Object {$_.FullName})
& javac --release 21 -encoding UTF-8 -cp 'lib/*' -d build/manual $files
if($LASTEXITCODE -ne 0){throw 'Java compilation failed'}
& java '-Djava.awt.headless=true' -cp 'build/manual;lib/*' smarthome.CoreTest plugins/example-controller.jar
if($LASTEXITCODE -ne 0){throw 'Core or SQLite tests failed'}
& java '-Dsmarthome.validation=true' '-Dorg.lwjgl.system.stackSize=512' -cp 'build/manual;lib/*' smarthome.render.GpuSmoke
if($LASTEXITCODE -ne 0){throw 'GPU smoke test failed'}
