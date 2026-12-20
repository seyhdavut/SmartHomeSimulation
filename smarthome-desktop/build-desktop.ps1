# Masaüstü arayüzünü derler. Motor (smarthome-engine) kardeş klasör olarak beklenir;
# başka konum için: $env:SMARTHOME_ENGINE_DIR = 'C:\yol\smarthome-engine'
param([switch]$Run, [switch]$Cpu, [switch]$Vulkan)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$engine = if ($env:SMARTHOME_ENGINE_DIR) { $env:SMARTHOME_ENGINE_DIR } else { Join-Path $PSScriptRoot '..\smarthome-engine' }
$engine = (Resolve-Path -LiteralPath $engine).Path
if (-not (Test-Path (Join-Path $engine 'build\core\smarthome'))) {
    & (Join-Path $engine 'build-core.ps1')
}
$cp = "$engine\build\core;$engine\lib\*"
New-Item -ItemType Directory -Force build/desktop | Out-Null
$files = @(Get-ChildItem src/desktop/java -Recurse -Filter *.java | ForEach-Object { $_.FullName })
& javac --release 21 -encoding UTF-8 -cp $cp -d build/desktop $files
if ($LASTEXITCODE -ne 0) { throw 'Desktop compilation failed' }
if ($Run) {
    $opts = @('--enable-native-access=ALL-UNNAMED')
    $args2 = @()
    if ($Vulkan) {
        if (-not $env:VULKAN_SDK) { $env:VULKAN_SDK = 'D:\VULKAN_SDK_1.4.363.1' }
        $shader = Join-Path $engine 'build\shaders\room.comp.spv'
        New-Item -ItemType Directory -Force (Split-Path $shader) | Out-Null
        & "$env:VULKAN_SDK\Bin\glslc.exe" --target-env=vulkan1.3 --target-spv=spv1.3 -O (Join-Path $engine 'shaders\room.comp') -o $shader
        if ($LASTEXITCODE -ne 0) { throw 'Shader compilation failed' }
        $opts += '-Dsmarthome.validation=true', "-Dsmarthome.shader=$shader"
    } else { $args2 += '--cpu' }
    & java @opts -cp "build/desktop;$cp" smarthome.Main @args2
}