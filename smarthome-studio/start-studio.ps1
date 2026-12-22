
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Test-StudioJdk {
    param([string]$Directory)
    if ($Directory) {
        $compiler = Join-Path $Directory 'bin\javac.exe'
        if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { return $false }
    } else {
        $command = Get-Command javac.exe -ErrorAction SilentlyContinue
        if (-not $command) { return $false }
        $compiler = $command.Source
    }
    $version = & $compiler -version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^javac (\d+)') { return $false }
    return [int]$Matches[1] -ge 21
}

if ($env:STUDIO_JAVA_HOME) {
    if (-not (Test-StudioJdk $env:STUDIO_JAVA_HOME)) {
        throw 'STUDIO_JAVA_HOME must point to JDK 21 or newer.'
    }
} elseif ($env:JAVA_HOME -and (Test-StudioJdk $env:JAVA_HOME)) {
    $env:STUDIO_JAVA_HOME = $env:JAVA_HOME
} elseif (Test-StudioJdk '') {
    $env:STUDIO_JAVA_HOME = Split-Path (Split-Path (Get-Command javac.exe).Source)
} else {
    $installations = @('Java', 'Microsoft', 'Eclipse Adoptium', 'Amazon Corretto') |
        ForEach-Object { Join-Path $env:ProgramFiles $_ }
    $sdk = Get-ChildItem -Path $installations -Directory -ErrorAction SilentlyContinue |
        Where-Object { Test-StudioJdk $_.FullName } | Select-Object -First 1
    if (-not $sdk) { throw 'Install JDK 21 or set STUDIO_JAVA_HOME to an existing JDK.' }
    $env:STUDIO_JAVA_HOME = $sdk.FullName
}
if (-not (Get-Command node.exe -ErrorAction SilentlyContinue) -or
    -not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'Install Node.js 24.14 or newer, including npm.'
}
& node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 24 || (major === 24 && minor >= 14) ? 0 : 1)"
if ($LASTEXITCODE -ne 0) { throw 'Install Node.js 24.14 or newer, including npm.' }

if (-not $env:VULKAN_SDK) {
    $shaderCompiler = Get-Command glslc.exe -ErrorAction SilentlyContinue
    if ($shaderCompiler) {
        $env:VULKAN_SDK = Split-Path (Split-Path $shaderCompiler.Source)
    } else {
        $sdk = Get-ChildItem -Path 'C:\VulkanSDK\*','D:\VULKAN_SDK_*' -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'Bin\glslc.exe') } |
            Sort-Object Name -Descending | Select-Object -First 1
        if ($sdk) { $env:VULKAN_SDK = $sdk.FullName }
    }
}

$build = './scripts/build-java.mjs'
if ($env:VULKAN_SDK -and (Test-Path -LiteralPath (Join-Path $env:VULKAN_SDK 'Bin\glslc.exe'))) {
    & node $build --vulkan
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'The native Vulkan preview is unavailable. Starting Java simulation and Three.js Studio.'
        & node $build
    }
} else {
    & node $build
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$lock = Get-Item -LiteralPath './studio/package-lock.json'
$installed = Get-Item -LiteralPath './studio/node_modules/.package-lock.json' -ErrorAction SilentlyContinue
if (-not $installed -or $installed.LastWriteTimeUtc -lt $lock.LastWriteTimeUtc -or
    -not (Test-Path -LiteralPath './studio/node_modules/.bin/tsx.cmd') -or
    -not (Test-Path -LiteralPath './studio/node_modules/.bin/vite.cmd')) {
    & npm.cmd --prefix studio ci
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

& npm.cmd --prefix studio run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& npm.cmd --prefix studio start -- --open
exit $LASTEXITCODE
