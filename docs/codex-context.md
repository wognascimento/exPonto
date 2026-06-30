# Codex Context Handoff - ExPonto

Este documento resume o trabalho realizado na sessao para permitir continuidade do projeto sem depender do historico completo da conversa.

## Objetivo do Projeto

O ExPonto e um sistema de ponto eletronico para equipe externa, composto por aplicativo mobile e API backend.

Objetivos principais:

- Registrar entrada e saida de integrantes em clientes externos.
- Funcionar mesmo com internet instavel, mantendo apontamentos offline e sincronizando depois.
- Usar reconhecimento facial local para identificar integrantes no momento do ponto.
- Validar localizacao do apontamento em relacao ao cliente.
- Permitir ajustes de batida impar e localizacao pendente com aprovacao administrativa.
- Enviar relatorios por e-mail em XLSX.
- Controlar cronograma operacional por cliente/fase/funcao.
- Apoiar fluxo de publicacao Android na Google Play.
- Melhorar aderencia a LGPD com documentacao, retencao e protecoes locais.

## Stack Usada

### Aplicativo

- Expo SDK 54.
- React Native 0.81.5.
- Expo Router.
- TypeScript.
- SQLite local via `expo-sqlite`.
- SecureStore via `expo-secure-store`.
- Reconhecimento facial offline por modulo nativo Android/TFLite.
- Android nativo em Kotlin.
- Gradle/Android SDK.
- Pacote Android atual: `br.com.cipolatti.exponto`.

### API

- .NET 8 minimal API.
- PostgreSQL.
- Dapper.
- JWT.
- BCrypt para hash de senha.
- SMTP via `System.Net.Mail`.
- HostedService interno para alerta automatico de responsaveis sem apontamento.

### Documentacao e Publicacao

- Markdown em `docs/`.
- PDF gerado com Python/ReportLab.
- Assets da Google Play: icone 512x512 e feature graphic 1024x500.
- Scripts PowerShell para builds Android em caminho curto no Windows.

## Arquivos Criados ou Alterados

### API

- `api/Program.cs`
  - Incluidos fluxos de cadastro, recuperacao de senha, usuario vinculado, cronograma, ajustes, e-mails, views e limpeza/retencao.
  - `appsettings.Local.json` passou a carregar somente em ambiente `Development`.
  - Connection string aceita `ConnectionStrings:Postgres` e `ConnectionStrings:DefaultConnection`.
  - Cadastro reenvia senha provisoria se o usuario ja existe e ainda nao alterou a senha.
  - Cadastro avisa admin se o usuario ja existe e ja alterou a senha.
  - Assunto do e-mail de cadastro alterado para `Acesso ao aplicativo ExPonto`.
  - Notificacao administrativa para `Email:AdminAddress`.
  - Hosted service `MissingPointingAlertHostedService`.
- `api/schema.sql`
  - Criadas/atualizadas tabelas de cronograma, excecoes, ajustes, dispositivos, vinculos de usuarios, codigos de recuperacao e configuracoes.
  - Criadas views operacionais de resumo e dias sem apontamento.
- `api/appsettings.json`
  - Mantido sem segredos reais.
  - Incluidas secoes `MaintenanceApproval`, `MissingPointingAlert`, `DataRetention`.
- `api/README.md`
  - Atualizado com variaveis de ambiente, exemplos de deploy, endpoints e configuracoes.

### Aplicativo

- `app/app.json`
  - Nome do app ajustado para ExPonto.
  - Package Android alterado para `br.com.cipolatti.exponto`.
  - Ajustes de icone/splash/versionamento.
- `app/package.json`
  - Scripts adicionados/ajustados para APK/AAB release e build com caminho curto.
- `app/android/app/build.gradle`
  - Release signing por variaveis de ambiente.
  - Versionamento via config.
- `app/android/gradle.properties`
  - `expo.sqlite.useSQLCipher=true`.
  - Nova arquitetura ativa.
- `app/android/app/src/main/AndroidManifest.xml`
  - Ajustes de pacote/configuracao Android.
- `app/android/app/src/main/java/br/com/cipolatti/exponto/*`
  - Arquivos Kotlin movidos do pacote antigo `com.anonymous.controleponto`.
- `app/app/(tabs)/index.tsx`
  - Aba Ponto ajustada para identificacao facial automatica, evitar disparo sem rosto e regra de batida impar apos horario limite.
- `app/app/(tabs)/integrantes.tsx`
  - Biometria, vinculo de usuario, icones e sincronizacao.
- `app/app/(tabs)/clientes.tsx`
  - Clientes, filtro, ajustes de localizacao e remocao de informacoes que migraram para Meus Pontos.
- `app/app/(tabs)/meus-pontos.tsx`
  - Resumo, historico, ajustes de batida, envio por e-mail e exibicao de status aprovado/recusado.
- `app/app/_layout.tsx`
  - Estrutura de navegacao e nova aba Meus Pontos.
- `app/src/contexts/AuthContext.tsx`
  - Suporte a usuario master/vinculado.
- `app/src/services/offlineStorage.ts`
  - Cache offline, sincronismo, criptografia/SQLCipher e dados locais.
- `app/src/services/syncService.ts`
  - Sincronismo de integrantes, apontamentos, ajustes, clientes e cronograma.
- `app/src/services/offlineFaceRecognition.ts`
  - Motor facial offline e correcoes de tensor/captura.
- `app/android/app/src/main/res/**`
  - Icones e splash screen atualizados.

### Scripts

- `app/scripts/android-release-short-path.ps1`
  - Gera APK release usando caminho curto para contornar limite de path do Windows.
- `app/scripts/android-aab-short-path.ps1`
  - Gera AAB release em caminho curto.
- `app/scripts/generate-upload-keystore.ps1`
  - Auxilia criacao da keystore de upload.

### Documentacao

- `docs/manual_usuario.md`
- `docs/manual_usuario_com_telas.md`
- `docs/Manual_exPonto.pdf`
- `docs/Manual_exPonto_com_Telas.pdf`
- `docs/documentacao_api.md`
- `docs/roteiro_video_3_5_min.md`
- `docs/politica_privacidade_exponto_publicacao.md`
- `docs/politica_privacidade_exponto_publicacao.html`
- `docs/lgpd_checklist_exponto.md`
- `docs/lgpd_checklist_segredos.md`
- `docs/lgpd_fluxo_titular.md`
- `docs/lgpd_inventario_dados.md`
- `docs/lgpd_plano_incidente.md`
- `docs/lgpd_politica_privacidade_rascunho.md`
- `docs/lgpd_ripd_rascunho.md`
- `docs/generate_manual_com_telas_pdf.py`
- `docs/assets/manual-telas/*`
- `docs/assets/manual-telas/play-store/*`

### Git

- `.gitignore`
  - Incluidas pastas geradas/cache: `app/.gradle-user-home/`, `app/xp/`, `gh/`, `xp/`, `xponto-build/`.

## Decisoes Tecnicas

- A sincronizacao de apontamentos deve ocorrer no fluxo de sincronizacao, nao na leitura, para suportar uso sem internet.
- A aba Integrantes ficou responsavel por sincronizar integrantes e apontamentos.
- A aba Clientes ficou focada em clientes e ajustes de localizacao.
- Criada aba Meus Pontos para historico, resumo, ajustes de batida e envio por e-mail.
- Usuario vinculado pode operar em outro local, associado ao usuario master.
- Usuario vinculado recebe dados do master.
- Master recebe apontamentos e ajustes.
- Batidas impares nao entram no resumo nem no valor aprovado.
- Batidas impares devem permanecer visiveis em Meus Pontos para permitir solicitacao de ajuste.
- Batidas impares saem da aba Ponto apos horario limite configuravel no banco.
- A data do apontamento deve seguir a primeira entrada da jornada, mesmo quando a saida ocorre depois da meia-noite.
- Ajustes de batida devem aceitar saida no dia seguinte quando a jornada vira a noite.
- Ajuste de localizacao e ajuste de batida exigem motivo obrigatorio.
- Email de relatorio deve gerar XLSX anexo para nao inflar corpo do e-mail.
- `appsettings.Local.json` deve ser apenas local/desenvolvimento e nao deve sobrescrever `api.env` em producao.
- A API deve falhar em producao se `Jwt:Secret` ou connection string estiverem com padrao inseguro.
- `Email:AdminAddress` e usado como destino administrativo padrao.
- Para alerta automatico, a API usa um `HostedService`, nao cron do Linux.
- Para Google Play, o package foi alterado para `br.com.cipolatti.exponto` para evitar conflito com package anterior.

## Erros Encontrados e Solucoes Aplicadas

### Build Android no Windows

Erro:

- `Filename longer than 260 characters`.
- Falhas em CMake/Ninja para Reanimated/Screens/SafeArea.

Solucoes:

- Criados scripts de build em caminho curto.
- Limitado build para `arm64-v8a` nos comandos.
- Adicionados ignores para caches/pastas temporarias de build.

### Reanimated exigindo nova arquitetura

Erro:

- `Reanimated requires new architecture to be enabled`.

Solucao:

- `newArchEnabled=true` em `app/android/gradle.properties`.

### App travando no splash

Problema:

- App instalado mas preso no preload/splash.

Solucoes aplicadas durante a evolucao:

- Ajustes de package Android.
- Atualizacao de icone/splash.
- Correcoes em inicializacao e navegacao.

### Reconhecimento facial

Erros:

- Captura sem detectar olhos/nariz/boca.
- Face detectada sem pontos faciais.
- TensorFlow Lite com tamanho de buffer divergente:
  - `Cannot copy to a TensorFlowLite tensor (input) with 301056 bytes from a Java Buffer with 150528 bytes`.
- Ponto disparava sem rosto.
- Identificacao insegura, reconhecendo pessoas nao cadastradas.

Solucoes:

- Troca/ajuste do motor facial.
- Verificacao somente apos detectar rosto.
- Remocao do botao manual de verificar.
- Disparo automatico somente com rosto identificado.
- Ajustes no input do tensor.
- Remocao do som de captura.

### Sincronismo e cache offline

Problemas:

- Biometria recapturada sumia apos sincronizar.
- Sincronismo trazia biometria anterior.
- Dados existentes nao apareciam apos mudancas de criptografia/cache.
- Erro `Invalid key provided to SecureStore`.

Solucoes:

- Ajustes nas chaves de SecureStore.
- Ajustes em `offlineStorage.ts` e `syncService.ts`.
- Sincronismo de apontamentos migrado para fluxo de sincronizacao.

### Aba Clientes fechando app

Erro:

- `Couldn't find a navigation object. Is your component inside NavigationContainer?`

Solucao:

- Ajustes de uso de navegacao/focus e estrutura de tabs.

### API consultando apontamentos

Erro:

- PostgreSQL `42P08: nao foi possivel determinar o tipo de dados do parametro $3`.

Solucao:

- Ajustes nas queries/parametros para consulta de apontamentos.

### Configuracao de API em producao

Problemas:

- API abortava por `Jwt:Secret` padrao.
- Depois abortava por connection string nao configurada.
- `appsettings.Local.json` sobrescrevia `api.env` em producao.
- `Email:AdminAddress` estava indo para endereco local em vez do `api.env`.

Solucoes:

- `appsettings.Local.json` passou a carregar somente em `Development`.
- API aceita `ConnectionStrings:Postgres` e `ConnectionStrings:DefaultConnection`.
- `api.env` deve conter preferencialmente:
  - `ConnectionStrings__Postgres=...`
  - `Jwt__Secret=...`
  - `Email__AdminAddress=...`
- Logs adicionados para notificacoes administrativas de cadastro.

### Publicacao Google Play

Problemas:

- Package antigo `br.com.cipolatti.controleponto` exigia chave qualificada ja usada.
- AAB enviado em modo debug.
- Duvida sobre SHA-256 e verificacao de desenvolvedor.

Solucoes:

- Package alterado para `br.com.cipolatti.exponto`.
- Scripts de keystore e AAB release adicionados.
- Orientacao de versionamento em `app.json`.
- Criados assets Play Store.

## Pendencias

- Revisar warnings do `expo lint`.
- Confirmar em dispositivos reais:
  - reconhecimento facial em diferentes iluminacoes;
  - comportamento offline;
  - sincronismo apos recaptura de biometria;
  - fluxo de usuario vinculado;
  - ajustes de batida/localizacao;
  - envio de e-mails administrativos.
- Testar o HostedService de alerta automatico as 07:00 em producao.
- Confirmar se `api.env` no servidor possui `ConnectionStrings__Postgres`.
- Revisar e padronizar endpoints/documentacao de cronograma.
- Validar telas de aprovacao/recusa de manutencao com AD local.
- Revisar politica de privacidade com responsavel juridico/DPO.
- Confirmar retencao e expurgo de dados conforme regra real de negocio.
- Avaliar migrar HostedService para cron externo se houver necessidade de alta confiabilidade mesmo com API reiniciando.
- Criar testes automatizados para regras criticas:
  - jornada com virada de dia;
  - batidas impares;
  - aprovacao/recusa de ajustes;
  - cronograma e dia extra/funcao extra.

## Proximos Passos Recomendados

1. Publicar a branch mais recente no ambiente de teste.
2. Garantir que o `api.env` do servidor tenha:

   ```env
   ASPNETCORE_ENVIRONMENT=Production
   ConnectionStrings__Postgres=Host=...;Port=5432;Database=ponto_biometrico;Username=...;Password=...
   Jwt__Secret=...
   Email__Enabled=true
   Email__FromAddress=...
   Email__AdminAddress=...
   Email__Smtp__Host=...
   Email__Smtp__Port=587
   Email__Smtp__UserName=...
   Email__Smtp__Password=...
   Email__Smtp__EnableSsl=true
   MissingPointingAlert__Enabled=true
   MissingPointingAlert__OperationalEmail=...
   MissingPointingAlert__Hour=7
   MissingPointingAlert__Minute=0
   MissingPointingAlert__TimeZoneId=America/Sao_Paulo
   MissingPointingAlert__TargetDayOffset=-1
   ```

3. Reiniciar API e validar logs:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart kestrel-api-exponto.service
   sudo journalctl -u kestrel-api-exponto.service -f
   ```

4. Gerar APK/AAB release pelo caminho curto.
5. Subir nova versao em teste interno no Google Play.
6. Validar fluxo completo com pelo menos dois dispositivos e um usuario vinculado.
7. Fazer bateria de testes offline/online.
8. Revisar e corrigir warnings de lint.
9. Abrir/mesclar Pull Request no GitHub.

## Comandos Importantes Usados

### API

Build:

```powershell
dotnet build "C:\Users\wesley\Documents\Playground\exPonto\api\EquipeExterna.Api.csproj" --no-restore
```

Restore:

```powershell
dotnet restore "C:\Users\wesley\Documents\Playground\exPonto\api\EquipeExterna.Api.csproj"
```

Publicacao Linux/Debian:

```powershell
dotnet publish "C:\Users\wesley\Documents\Playground\exPonto\api\EquipeExterna.Api.csproj" -c Release -r linux-x64 --self-contained false
```

Service systemd:

```bash
sudo systemctl cat kestrel-api-exponto.service
sudo systemctl daemon-reload
sudo systemctl restart kestrel-api-exponto.service
sudo journalctl -u kestrel-api-exponto.service -f
```

### App

Build Android debug arm64:

```powershell
npm run android:dev:arm64
```

APK release:

```powershell
npm run android:apk:release
```

APK release com caminho curto:

```powershell
npm run android:apk:release:short
```

AAB release com caminho curto:

```powershell
npm run android:aab:release:short
```

Gerar keystore:

```powershell
npm run android:keystore:generate
```

Lint:

```powershell
npm.cmd run lint
```

Logcat filtrando o app:

```powershell
adb logcat | findstr /i "ReactNativeJS AndroidRuntime com.cipolatti exponto controleponto"
```

### Git

Status:

```powershell
git -C "C:\Users\wesley\Documents\Playground\exPonto" status --short
```

Criar branch:

```powershell
git -C "C:\Users\wesley\Documents\Playground\exPonto" switch -c codex/nova-versao-2026-05-18
```

Commit:

```powershell
git -C "C:\Users\wesley\Documents\Playground\exPonto" commit -m "Publica nova versao do ExPonto"
```

Push:

```powershell
git -C "C:\Users\wesley\Documents\Playground\exPonto" push -u origin codex/nova-versao-2026-05-18
```

## Branches e Commits Relevantes

- `master`
  - `d01146bf` - Snapshot do projeto atual antes da reestruturacao.
- `codex/ajustes-manual-roteiro`
  - `cbb5b87a` - Atualiza fluxo de pontos, recuperacao de senha e documentacao.
- `codex/nova-versao-2026-05-18`
  - `5b7dc388` - Publica nova versao do ExPonto.

## Observacoes Finais

- O projeto tem arquivos grandes de documentacao e assets, mas os caches/builds foram ignorados.
- `api/appsettings.Local.json` nao deve ser commitado e deve permanecer apenas no ambiente local.
- O ambiente de producao deve ser controlado por `api.env`.
- Ao alterar e-mail, JWT, banco ou URLs publicas, revisar o `api.env` e reiniciar o service.
- Para publicar no Google Play, usar sempre build release assinado, nunca debug.
