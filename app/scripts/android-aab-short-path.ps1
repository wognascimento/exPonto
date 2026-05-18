$ErrorActionPreference = 'Stop'

$appRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$sourceNodeModules = Join-Path $appRoot.Path 'node_modules'
$shortRoot = 'C:\xp'
$shortAppRoot = Join-Path $shortRoot 'app'
$shortNodeModules = Join-Path $shortAppRoot 'node_modules'
$shortAndroidRoot = Join-Path $shortAppRoot 'android'
$gradleHome = Join-Path $shortRoot 'gh'
$javaHome = 'C:\Program Files\Java\jdk-21'
$androidSdkHome = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$outputAab = Join-Path $appRoot.Path 'android\app\build\outputs\bundle\release\app-release.aab'
$shortOutputAab = Join-Path $shortAppRoot 'android\app\build\outputs\bundle\release\app-release.aab'

function Invoke-Robocopy {
  param(
    [string]$Source,
    [string]$Destination,
    [string[]]$ExtraArgs = @()
  )

  $args = @(
    $Source,
    $Destination,
    '/MIR',
    '/MT:16',
    '/R:1',
    '/W:1',
    '/NFL',
    '/NDL',
    '/NJH',
    '/NJS',
    '/NP'
  ) + $ExtraArgs

  & robocopy @args | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "Falha ao copiar '$Source' para '$Destination'. Codigo do robocopy: $LASTEXITCODE"
  }
}

function Remove-GeneratedAndroidArtifacts {
  param([string]$RootPath)

  $targets = @(
    (Join-Path $RootPath 'android\.gradle'),
    (Join-Path $RootPath 'android\build'),
    (Join-Path $RootPath 'android\app\.cxx'),
    (Join-Path $RootPath 'android\app\build')
  )

  foreach ($target in $targets) {
    if (Test-Path $target) {
      Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  $nodeModulesPath = Join-Path $RootPath 'node_modules'
  if (Test-Path $nodeModulesPath) {
    Get-ChildItem -Path $nodeModulesPath -Directory -Recurse -ErrorAction SilentlyContinue |
      Where-Object {
        $_.FullName -match '\\android\\build$' -or
        $_.FullName -match '\\android\\\.cxx$' -or
        $_.FullName -match '\\android\\\.gradle$'
      } |
      ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
      }
  }
}

function Invoke-Gradle([string]$Arguments) {
  & cmd /c "gradlew.bat --no-daemon --console=plain $Arguments"
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
}

New-Item -ItemType Directory -Path $shortRoot -Force | Out-Null
New-Item -ItemType Directory -Path $shortAppRoot -Force | Out-Null
New-Item -ItemType Directory -Path $gradleHome -Force | Out-Null

Remove-GeneratedAndroidArtifacts -RootPath $shortAppRoot

Invoke-Robocopy -Source $appRoot.Path -Destination $shortAppRoot -ExtraArgs @(
  '/XD', '.android-sdk', '.expo', '.metro-cache', 'node_modules', 'xp', 'android\app\build', 'android\.gradle', 'android\app\.cxx'
)

if (-not (Test-Path $sourceNodeModules)) {
  throw "Nao foi possivel localizar node_modules em $sourceNodeModules"
}

Invoke-Robocopy -Source $sourceNodeModules -Destination $shortNodeModules -ExtraArgs @(
  '/XD', 'android\build', 'android\.cxx', 'android\.gradle'
)

Remove-GeneratedAndroidArtifacts -RootPath $shortAppRoot

if (-not (Test-Path $shortAndroidRoot)) {
  throw "Nao foi possivel localizar o projeto Android em $shortAndroidRoot"
}

$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = $androidSdkHome
$env:ANDROID_SDK_ROOT = $androidSdkHome
$env:GRADLE_USER_HOME = $gradleHome
$env:NODE_ENV = 'production'
$env:PATH = "$($env:JAVA_HOME)\bin;$($env:ANDROID_HOME)\platform-tools;$($env:PATH)"

try {
  Set-Location $shortAndroidRoot
  & cmd /c 'gradlew.bat --stop' | Out-Null
  Invoke-Gradle 'app:bundleRelease -x lint -x test --configure-on-demand --no-build-cache -PreactNativeArchitectures=arm64-v8a'

  if (-not (Test-Path $shortOutputAab)) {
    throw 'Build finalizada sem gerar o AAB release.'
  }

  $outputDirectory = Split-Path $outputAab -Parent
  if (-not (Test-Path $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
  }

  Copy-Item -LiteralPath $shortOutputAab -Destination $outputAab -Force
}
finally {
  Set-Location $appRoot.Path
}
