# Equipe Externa API ASP.NET Core

API ASP.NET Core criada para substituir o backend FastAPI mantendo os contratos usados pelo app Expo.
Esta versao usa PostgreSQL.

Documentacao completa de uso dos endpoints, payloads e cronograma:

- `docs/documentacao_api.md`

## Banco de dados

1. Crie o banco:

```sql
create database ponto_biometrico;
```

2. Execute o schema:

```powershell
psql "Host=192.168.0.23;Port=5432;Database=ponto_biometrico;Username=postgres" -f api/schema.sql
```

3. Ajuste a connection string em `appsettings.Local.json` ou por variavel de ambiente:

- `ConnectionStrings__Postgres`

## Executar

```powershell
dotnet run --project api/EquipeExterna.Api.csproj --urls http://0.0.0.0:5000
```

Configure `ConnectionStrings:Postgres` e `Jwt:Secret` por `appsettings.Local.json` ou variaveis de ambiente:

- `ConnectionStrings__Postgres`
- `Jwt__Secret`
- `AppLinks__UrlAndroid`
- `AppLinks__UrlIos`
- `Email__Enabled`
- `Email__FromAddress`
- `Email__AdminAddress`
- `Email__Smtp__Host`
- `Email__Smtp__Port`
- `Email__Smtp__UserName`
- `Email__Smtp__Password`
- `Email__Smtp__EnableSsl`
- `MaintenanceApproval__AdminEmail`
- `MaintenanceApproval__PublicBaseUrl`
- `MaintenanceApproval__AdValidationUrl`
- `MaintenanceApproval__AdValidationApiKey`
- `MissingPointingAlert__Enabled`
- `MissingPointingAlert__OperationalEmail`
- `MissingPointingAlert__Hour`
- `MissingPointingAlert__Minute`
- `MissingPointingAlert__TimeZoneId`
- `MissingPointingAlert__TargetDayOffset`

O arquivo versionado `api/appsettings.json` deve permanecer sem segredos reais. Para desenvolvimento local, use `api/appsettings.Local.json`, que ja esta ignorado no Git:

```json
{
  "ConnectionStrings": {
    "Postgres": "Host=SEU_HOST;Port=5432;Database=ponto_biometrico;Username=SEU_USUARIO;Password=SUA_SENHA"
  },
  "Jwt": {
    "Secret": "gere-um-segredo-forte-para-desenvolvimento"
  },
  "Email": {
    "Enabled": true,
    "FromName": "Equipe Externa",
    "FromAddress": "no-reply@suaempresa.com.br",
    "AdminAddress": "admin@suaempresa.com.br",
    "Smtp": {
      "Host": "smtp.suaempresa.com.br",
      "Port": 587,
      "UserName": "usuario-smtp",
      "Password": "senha-smtp",
      "EnableSsl": true
    }
  }
}
```

Em ambientes fora de desenvolvimento, a API agora falha ao iniciar se ainda estiver com a connection string padrao ou com `Jwt:Secret` padrao.

Depois aponte o app para a API:

```powershell
$env:EXPO_PUBLIC_BACKEND_URL="http://192.168.3.156:5000"
```

## Fluxo de autorizacao do usuario

Ao criar um usuario, envie as funcoes autorizadas. Clientes sao globais para todos os usuarios; o aplicativo carrega todos no cache e exibe apenas os proximos pelo GPS/raio.

```json
{
  "nome": "Joao Silva",
  "email": "joao@empresa.com",
  "url_android": "https://link-temporario-android",
  "url_ios": "https://link-temporario-ios",
  "funcoes": [
    { "funcao": "Encarregado", "valor": 180 },
    { "funcao": "Ajudante", "valor": 120 }
  ]
}
```

O campo `valor` representa o valor da diaria da funcao.
O campo `password` nao deve ser enviado no cadastro. A API gera uma senha temporaria aleatoria, salva apenas o hash no banco e envia a senha no e-mail de boas-vindas.
Os campos `url_android` e `url_ios` sao opcionais. Quando enviados, sobrescrevem os links globais configurados em `AppLinks` apenas para o e-mail desse cadastro.

## E-mail de boas-vindas

Ao criar um usuario em `POST /api/auth/register`, a API pode enviar automaticamente os dados de acesso e os botoes de download do aplicativo.

O cadastro usa uma transacao: se o e-mail nao for enviado, a API desfaz a criacao do usuario, funcoes e autorizacoes e retorna erro. Assim nao ficam usuarios criados sem notificacao.

Quando `Email:Enabled` estiver `false`, o cadastro tambem sera recusado nesse fluxo, porque o usuario nao receberia a senha temporaria.

Por padrao, configure o envio assim:

```json
"Email": {
  "Enabled": false
}
```

Para ativar, configure SMTP em `appsettings.json` ou por variaveis de ambiente:

```json
"AppLinks": {
  "UrlAndroid": "https://link-do-aplicativo-android",
  "UrlIos": "https://link-do-aplicativo-ios"
},
  "Email": {
    "Enabled": true,
    "FromName": "Equipe Externa",
    "FromAddress": "no-reply@suaempresa.com.br",
    "AdminAddress": "admin@suaempresa.com.br",
    "Smtp": {
    "Host": "smtp.suaempresa.com.br",
    "Port": 587,
    "UserName": "usuario-smtp",
    "Password": "senha-smtp",
    "EnableSsl": true
  }
}
```

O e-mail mostra badges clicaveis no estilo Google Play e App Store apenas quando houver uma URL valida configurada ou enviada no cadastro. A URL nao aparece como texto no corpo do e-mail.

Para alterar funcoes de um usuario existente:

```http
PUT /api/users/{id}/authorizations
```

```json
{
  "funcoes": [
    { "funcao": "Motorista", "valor": 200 }
  ]
}
```

O campo `cliente_ids` existe no contrato para uso futuro, mas neste fluxo atual o app usa a lista global de clientes e filtra os proximos.

## Bloqueio de dispositivo

O aplicativo envia um `device_id` persistente no login. Para cada usuario, apenas o ultimo dispositivo autenticado fica ativo.

Quando o mesmo usuario acessa em um novo dispositivo:

- a API bloqueia o dispositivo ativo anterior;
- remove as sessoes antigas do usuario;
- retorna `previous_device_blocked = true` para o novo dispositivo.

Quando um dispositivo que estava bloqueado faz login novamente:

- a API reativa esse dispositivo;
- bloqueia o outro dispositivo que estava ativo;
- retorna `current_device_was_blocked = true`;
- o app limpa os dados locais e sincroniza novamente.

Se um dispositivo bloqueado tentar usar uma sessao antiga, a API retorna `401` e o app limpa o cache local.

## Offline no dispositivo

O aplicativo usa SQLite local para os dados operacionais offline:

- clientes;
- integrantes;
- funcoes;
- embeddings/assinaturas faciais dos integrantes;
- apontamentos pendentes;
- metadados de sincronizacao.

O SecureStore permanece para dados sensiveis, como token, identificador persistente do dispositivo e chaves protegidas por biometria do aparelho.

Na troca ou reativacao de dispositivo, o app apaga o SQLite local e sincroniza os dados novamente a partir da API.

## Rotas principais

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `PUT /api/users/{id}/authorizations`
- `GET|POST /api/funcoes`
- `GET|POST /api/integrantes`
- `GET|POST /api/clientes`
- `GET|POST /api/apontamentos`
- `POST /api/apontamentos/identificar`
- `POST /api/sync/apontamentos`
- `GET /api/integrantes/face-encodings`
- `GET|POST /api/usuarios-vinculados`
- `GET /api/cronograma/fases?cliente_id=...`
- `POST /api/cronograma/fases`
- `POST /api/cronograma/importar`
- `GET /api/manutencoes-excecoes/{id}/aprovar?token=...`
- `GET /api/manutencoes-excecoes/{id}/recusar?token=...`
- `POST /api/solicitacoes-ajuste`
- `POST /api/solicitacoes-ajuste-batida`

Observacao: a API .NET usa uma assinatura local derivada da imagem para compatibilidade inicial. Para producao, o ideal e acoplar um servico especializado de reconhecimento facial/liveness.

## Cronograma e manutencao

Novas integracoes devem usar o campo `fase` em cronograma. O campo antigo `sigla` nao deve ser usado em novos envios.

Fases previstas:

- `MONTAGEM`
- `MANUTENCAO`
- `DESMONTAGEM`

A rota `POST /api/cronograma/importar` permite enviar clientes, fases e limites de funcoes em uma unica chamada. Os limites de funcoes do cronograma sao comparados por nome/base da funcao, nao pelo `funcao_id` vinculado ao usuario.

Quando uma manutencao nao for identificada, a API envia email para aprovacao ou recusa e atualiza o status na proxima sincronizacao do app.

## Alerta diario de apontamento nao enviado

A API possui um job interno que pode enviar email diario para a equipe operacional com os responsaveis que tinham cronograma no dia, mas nao enviaram apontamento.

Configuracao sugerida no `api.env`:

```text
MissingPointingAlert__Enabled=true
MissingPointingAlert__OperationalEmail=operacional@empresa.com.br
MissingPointingAlert__Hour=7
MissingPointingAlert__Minute=0
MissingPointingAlert__TimeZoneId=America/Sao_Paulo
MissingPointingAlert__TargetDayOffset=0
```

`TargetDayOffset=0` consulta o dia atual. Use `-1` caso queira alertar sobre o dia anterior.

## Cadastro de clientes sem autenticacao

As rotas de clientes ficam abertas para carga/importacao:

- `GET /api/clientes`
- `POST /api/clientes`

Formato direto, igual aos campos principais da tabela PostgreSQL:

```json
{
  "id_aprovado": "10",
  "nome": "IMPERIAL SHOPPING",
  "sigla": "IAL",
  "latitude": -5.52639,
  "longitude": -47.47754,
  "raio": 200
}
```

Para enviar mais de um cliente na mesma requisicao, envie um array:

```json
[
  {
    "id_aprovado": "10",
    "nome": "IMPERIAL SHOPPING",
    "sigla": "IAL",
    "latitude": -5.52639,
    "longitude": -47.47754,
    "raio": 200
  },
  {
    "id_aprovado": "7",
    "nome": "JK SHOPPING & TOWER",
    "sigla": "JKS",
    "latitude": -15.83722,
    "longitude": -48.04028,
    "raio": 200
  }
]
```

O cadastro usa `id_aprovado` como chave de importacao: se o cliente ja existir, ele atualiza nome, sigla, latitude, longitude e raio.

Tambem continua aceitando o formato usado pelo app:

```json
{
  "id_aprovado": "10",
  "nome": "IMPERIAL SHOPPING",
  "sigla": "IAL",
  "geolocalizacao": {
    "latitude": -5.52639,
    "longitude": -47.47754
  },
  "raio": 200
}
```
