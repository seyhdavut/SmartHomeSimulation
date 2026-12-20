$ErrorActionPreference='Stop'
if (-not $env:VULKAN_SDK) {$env:VULKAN_SDK='D:\VULKAN_SDK_1.4.363.1'}
$env:Path="$env:VULKAN_SDK\Bin;$env:Path"
java -version
javac -version
if(Get-Command gradle -ErrorAction SilentlyContinue){gradle --version}else{Write-Host 'Gradle not installed (manual JAR workflow available)'}
if(!(Test-Path "$env:VULKAN_SDK\Bin\glslc.exe")){throw 'SDK not found'}
& "$env:VULKAN_SDK\Bin\glslc.exe" --version
& "$env:VULKAN_SDK\Bin\vulkaninfo.exe" --summary
