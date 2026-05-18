$ErrorActionPreference = 'Stop'

$appRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$keystorePath = Join-Path $appRoot.Path 'android\app\upload-keystore.jks'
$javaHome = $env:JAVA_HOME
if ([string]::IsNullOrWhiteSpace($javaHome)) {
  $javaHome = 'C:\Program Files\Java\jdk-21'
}

$keytool = Join-Path $javaHome 'bin\keytool.exe'
if (-not (Test-Path $keytool)) {
  throw "Nao foi possivel localizar keytool em $keytool. Configure JAVA_HOME."
}

if (Test-Path $keystorePath) {
  throw "Ja existe uma chave em $keystorePath. Guarde esse arquivo com seguranca e nao gere outra para o mesmo app."
}

$alias = Read-Host 'Alias da chave' 
if ([string]::IsNullOrWhiteSpace($alias)) {
  $alias = 'exponto-upload'
}

$passwordSecure = Read-Host 'Senha da chave/keystore' -AsSecureString
$passwordPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($passwordSecure)
$password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPtr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPtr)

if ([string]::IsNullOrWhiteSpace($password) -or $password.Length -lt 8) {
  throw 'Use uma senha com pelo menos 8 caracteres.'
}

& $keytool `
  -genkeypair `
  -v `
  -storetype JKS `
  -keystore $keystorePath `
  -alias $alias `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000 `
  -storepass $password `
  -keypass $password `
  -dname 'CN=ExPonto, OU=Cipolatti, O=Cipolatti, L=Sao Paulo, ST=SP, C=BR'

if ($LASTEXITCODE -ne 0) {
  throw "Falha ao gerar keystore. Codigo: $LASTEXITCODE"
}

Write-Host ''
Write-Host 'Chave criada em:'
Write-Host $keystorePath
Write-Host ''
Write-Host 'Configure antes de gerar o AAB:'
Write-Host ('$env:EXPONTO_UPLOAD_STORE_FILE="' + $keystorePath + '"')
Write-Host ('$env:EXPONTO_UPLOAD_STORE_PASSWORD="' + $password + '"')
Write-Host ('$env:EXPONTO_UPLOAD_KEY_ALIAS="' + $alias + '"')
Write-Host ('$env:EXPONTO_UPLOAD_KEY_PASSWORD="' + $password + '"')
Write-Host ''
Write-Host 'Fingerprints da chave:'
& $keytool -list -v -keystore $keystorePath -alias $alias -storepass $password
