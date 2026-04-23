$ErrorActionPreference = 'Stop'

$appRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$targets = @(
  'android\app\.cxx',
  'android\app\build\outputs\apk\release',
  'android\app\build\generated\assets\createBundleReleaseJsAndAssets',
  'android\app\build\intermediates\sourcemaps\react\release'
)

foreach ($relativePath in $targets) {
  $target = Join-Path $appRoot $relativePath
  if (Test-Path $target) {
    $resolved = Resolve-Path $target
    if (-not $resolved.Path.StartsWith($appRoot.Path, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Caminho fora do app: $($resolved.Path)"
    }

    Remove-Item -LiteralPath $resolved.Path -Recurse -Force
  }
}
