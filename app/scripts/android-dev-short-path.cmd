@echo off
setlocal

set "DRIVE=X:"
set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "APP_DIR=%%~fI"
set "JAVA_HOME=C:\Program Files\Java\jdk-21"
set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"

set "CREATED_SUBST=0"
for /f "tokens=2 delims=>" %%I in ('subst %DRIVE% 2^>nul') do set "CURRENT_SUBST=%%~fI"

if defined CURRENT_SUBST (
  if /I not "%CURRENT_SUBST%"=="%APP_DIR%" (
    echo A unidade %DRIVE% ja esta em uso para "%CURRENT_SUBST%". Remova com: subst %DRIVE% /D
    exit /b 1
  )
) else (
  subst %DRIVE% "%APP_DIR%"
  if %ERRORLEVEL% NEQ 0 (
    echo Nao foi possivel criar o atalho %DRIVE% para "%APP_DIR%".
    exit /b 1
  )
  set "CREATED_SUBST=1"
)

cd /d %DRIVE%
call npm run android:dev:arm64
set "BUILD_EXIT=%ERRORLEVEL%"

cd /d "%APP_DIR%"
if "%CREATED_SUBST%"=="1" subst %DRIVE% /D

exit /b %BUILD_EXIT%
