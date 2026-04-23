$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$AndroidHome = Join-Path $ProjectRoot ".android-sdk"
$PlatformTools = Join-Path $AndroidHome "platform-tools"
$Adb = Join-Path $PlatformTools "adb.exe"
$JavaHome = "C:\Program Files\Java\jdk-21"

if (-not (Test-Path $Adb)) {
    throw "ADB nao encontrado em $Adb. Baixe o Android platform-tools para .android-sdk antes de iniciar."
}

$env:ANDROID_HOME = $AndroidHome
$env:ANDROID_SDK_ROOT = $AndroidHome
if (Test-Path $JavaHome) {
    $env:JAVA_HOME = $JavaHome
    $env:PATH = "$JavaHome\bin;$PlatformTools;$env:PATH"
} else {
    $env:PATH = "$PlatformTools;$env:PATH"
}

Write-Host "ANDROID_HOME=$env:ANDROID_HOME"
Write-Host "JAVA_HOME=$env:JAVA_HOME"
Write-Host "Verificando dispositivo Android via USB..."
& $Adb devices -l

Write-Host ""
Write-Host "Iniciando Expo no Android..."
npx expo start --android
