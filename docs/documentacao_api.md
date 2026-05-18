# Documentacao de Uso da API - ExPonto

Esta documentacao mostra como consumir a API do ExPonto em homologacao ou producao.

Base URL de exemplo:

```text
https://api.cipolatti.com.br:5000
```

Em ambiente local:

```text
http://localhost:5000
```

Todas as rotas JSON usam:

```http
Content-Type: application/json
```

---

## 1. Autenticacao

### Criar usuario e enviar funcoes

```http
POST /api/auth/register
```

Essa rota cria o usuario, gera uma senha temporaria, grava as funcoes autorizadas e envia o email de boas-vindas. O campo `password` nao deve ser enviado: a API gera a senha automaticamente. Se o email nao for enviado, a API desfaz o cadastro e retorna erro.

Corpo minimo:

```json
{
  "nome": "Joao Silva",
  "email": "joao.silva@empresa.com.br",
  "funcoes": [
    {
      "funcao": "MONTADOR",
      "valor": 180
    },
    {
      "funcao": "ELETRICISTA",
      "valor": 220
    }
  ]
}
```

Corpo completo, com links do aplicativo no email:

```json
{
  "nome": "Joao Silva",
  "email": "joao.silva@empresa.com.br",
  "url_android": "https://servidor/app-release.apk",
  "url_ios": "https://apps.apple.com/app/id000000000",
  "funcoes": [
    {
      "funcao": "MONTADOR",
      "valor": 180
    },
    {
      "funcao": "ENCARREGADO",
      "valor": 260
    }
  ],
  "cliente_ids": []
}
```

Exemplo em PowerShell:

```powershell
$body = @{
  nome = "Joao Silva"
  email = "joao.silva@empresa.com.br"
  url_android = "https://servidor/app-release.apk"
  funcoes = @(
    @{ funcao = "MONTADOR"; valor = 180 },
    @{ funcao = "ELETRICISTA"; valor = 220 }
  )
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Method Post `
  -Uri "https://api.cipolatti.com.br:5000/api/auth/register" `
  -ContentType "application/json" `
  -Body $body
```

Retorno resumido:

```json
{
  "id": "id-do-usuario",
  "owner_id": "id-do-usuario",
  "nome": "Joao Silva",
  "email": "joao.silva@empresa.com.br",
  "must_change_password": true,
  "ativo": true,
  "funcoes": [
    {
      "id": "id-da-funcao",
      "funcao": "MONTADOR",
      "valor": 180
    }
  ]
}
```

Observacoes:

- `funcao` e o nome operacional da funcao.
- `valor` e o valor da diaria usado nos resumos.
- O usuario recebe a senha temporaria por email.
- No primeiro acesso, o app pode exigir troca de senha.
- `cliente_ids` existe no contrato, mas o fluxo atual usa clientes globais e filtro por GPS/raio.

### Alterar funcoes de um usuario

```http
PUT /api/users/{id}/authorizations
Authorization: Bearer {token}
```

Corpo:

```json
{
  "funcoes": [
    {
      "funcao": "MOTORISTA",
      "valor": 200
    },
    {
      "funcao": "AJUDANTE",
      "valor": 150
    }
  ],
  "cliente_ids": []
}
```

Essa chamada substitui a lista de funcoes autorizadas do usuario.

### Login

```http
POST /api/auth/login
```

Exemplo em PowerShell:

```powershell
$body = @{
  username = "usuario"
  password = "senha"
} | ConvertTo-Json

$login = Invoke-RestMethod `
  -Method Post `
  -Uri "https://api.cipolatti.com.br:5000/api/auth/login" `
  -ContentType "application/json" `
  -Body $body

$token = $login.token
$headers = @{ Authorization = "Bearer $token" }
```

### Usuario logado

```http
GET /api/auth/me
Authorization: Bearer {token}
```

### Alterar senha

```http
POST /api/auth/change-password
Authorization: Bearer {token}
```

Corpo:

```json
{
  "senha_atual": "SenhaAtual",
  "nova_senha": "NovaSenhaForte"
}
```

### Recuperar senha

```http
POST /api/auth/forgot-password
POST /api/auth/reset-password
```

O envio depende das configuracoes SMTP da API.

---

## 2. Usuarios vinculados

Usuario vinculado e usado quando outro aparelho precisa apontar em local diferente, mas vinculado ao master.

### Listar vinculados

```http
GET /api/usuarios-vinculados
Authorization: Bearer {token}
```

### Criar vinculo

```http
POST /api/usuarios-vinculados
Authorization: Bearer {token}
```

Corpo:

```json
{
  "usuario_vinculado_id": "id-do-usuario-vinculado"
}
```

---

## 3. Funcoes

As funcoes operacionais do cronograma usam funcao base. A funcao do integrante continua vinculada ao usuario, mas o limite do cronograma compara pelo nome/base da funcao.

### Listar funcoes

```http
GET /api/funcoes
Authorization: Bearer {token}
```

### Criar funcao

```http
POST /api/funcoes
Authorization: Bearer {token}
```

Corpo:

```json
{
  "funcao": "MONTADOR",
  "valor": 180
}
```

### Atualizar funcao

```http
PUT /api/funcoes/{id}
Authorization: Bearer {token}
```

---

## 4. Integrantes

### Listar integrantes do usuario

```http
GET /api/integrantes
Authorization: Bearer {token}
```

### Listar todos integrantes acessiveis

```http
GET /api/integrantes/all
Authorization: Bearer {token}
```

### Buscar biometrias

```http
GET /api/integrantes/face-encodings
Authorization: Bearer {token}
```

### Criar integrante

```http
POST /api/integrantes
Authorization: Bearer {token}
```

Corpo exemplo:

```json
{
  "nome": "Joao da Silva",
  "funcao_id": "id-da-funcao",
  "face_encoding": "[0.123,0.456]"
}
```

---

## 5. Clientes

As rotas de clientes podem ser usadas para carga/importacao.

### Listar clientes

```http
GET /api/clientes
```

### Criar ou atualizar cliente

```http
POST /api/clientes
```

Corpo:

```json
{
  "id_aprovado": "CLI001",
  "sigla": "CLI001",
  "nome": "Cliente Exemplo",
  "endereco": "Rua Exemplo, 100",
  "latitude": -23.281870,
  "longitude": -45.989808,
  "raio": 150
}
```

### Buscar clientes proximos

```http
GET /api/clientes/nearby?latitude=-23.281870&longitude=-45.989808
Authorization: Bearer {token}
```

---

## 6. Apontamentos

### Registrar apontamento

```http
POST /api/apontamentos
Authorization: Bearer {token}
```

Corpo exemplo:

```json
{
  "integrante_id": "id-integrante",
  "cliente_id": "id-cliente",
  "data_hora": "2026-04-23T19:11:00-03:00",
  "latitude": -23.281870,
  "longitude": -45.989808,
  "origem": "app"
}
```

### Listar apontamentos

```http
GET /api/apontamentos
Authorization: Bearer {token}
```

Filtros comuns:

```text
?cliente_id={id}&data_inicio=2026-04-01&data_fim=2026-04-30
```

### Sincronizar apontamentos offline

```http
POST /api/sync/apontamentos
Authorization: Bearer {token}
```

Corpo:

```json
{
  "apontamentos": [
    {
      "local_id": "uuid-local",
      "integrante_id": "id-integrante",
      "cliente_id": "id-cliente",
      "data_hora": "2026-04-23T19:11:00-03:00",
      "latitude": -23.281870,
      "longitude": -45.989808
    }
  ]
}
```

### Atualizar cache de apontamentos no app

```http
GET /api/apontamentos/sync-cache
Authorization: Bearer {token}
```

Essa rota e usada pelo aplicativo para trazer apontamentos ja existentes na API, status de aprovacoes, recusas, cronograma e manutencao.

### Presentes no cliente

```http
GET /api/apontamentos/presentes/{clienteId}
Authorization: Bearer {token}
```

---

## 7. Cronograma

As rotas de cronograma podem ser usadas pela equipe operacional para cadastrar fases do cliente sem login no aplicativo.

Campos principais:

- `cliente_id`: id do cliente na API.
- `id_aprovado`: codigo externo aprovado do cliente, quando usado na importacao.
- `fase`: nome da fase. Exemplo: `MONTAGEM`, `MANUTENCAO`, `DESMONTAGEM`.
- `data_inicio`: inicio da fase.
- `data_fim`: fim da fase.
- `funcoes`: limites por funcao base.

Importante: o campo correto e `fase`. Nao usar `sigla` nas novas integracoes.

### Listar fases de um cliente

```http
GET /api/cronograma/fases?cliente_id={clienteId}
```

### Criar fase

```http
POST /api/cronograma/fases
```

Corpo:

```json
{
  "cliente_id": "id-cliente",
  "fase": "MONTAGEM",
  "data_inicio": "2026-04-20",
  "data_fim": "2026-04-23",
  "funcoes": [
    {
      "funcao": "MONTADOR",
      "limite_integrantes": 10
    },
    {
      "funcao": "ELETRICISTA",
      "limite_integrantes": 2
    }
  ]
}
```

### Importar clientes e cronograma de uma vez

```http
POST /api/cronograma/importar
```

Corpo:

```json
{
  "clientes": [
    {
      "id_aprovado": "CLI001",
      "sigla": "CLI001",
      "nome": "Cliente Exemplo",
      "endereco": "Rua Exemplo, 100",
      "latitude": -23.281870,
      "longitude": -45.989808,
      "raio_metros": 150
    }
  ],
  "cronograma_fases": [
    {
      "id_aprovado": "CLI001",
      "fase": "MONTAGEM",
      "data_inicio": "2026-04-20",
      "data_fim": "2026-04-23",
      "funcoes": [
        {
          "funcao": "MONTADOR",
          "limite_integrantes": 10
        }
      ]
    },
    {
      "id_aprovado": "CLI001",
      "fase": "MANUTENCAO",
      "data_inicio": "2026-04-30",
      "data_fim": "2026-04-30",
      "funcoes": [
        {
          "funcao": "TECNICO MANUTENCAO",
          "limite_integrantes": 3
        }
      ]
    }
  ]
}
```

---

## 8. Regras automaticas do cronograma

Ao sincronizar apontamentos, a API classifica cada registro:

- `fase`: fase encontrada pela data.
- `dia_extra`: quando a data passa da ultima fase prevista.
- `funcao_extra`: quando o limite da funcao foi excedido.
- `manutencao_status`: quando manutencao precisa de aprovacao.

Se houver pendencia, o valor do apontamento nao deve entrar como aprovado ate a aprovacao.

---

## 9. Manutencao nao identificada

Quando um apontamento acontece depois da montagem, antes da desmontagem, e nao existe fase de manutencao para a data, a API cria uma excecao de manutencao.

Fluxo:

1. API marca o apontamento como manutencao pendente.
2. API envia email para o setor de manutencao.
3. O email contem links de aprovar e recusar.
4. O usuario informa login AD, senha e motivo.
5. Se aprovado, a API cria a fase MANUTENCAO para aquela data.
6. Se recusado, o app recebe status recusado na sincronizacao.

### Links de aprovacao

```http
GET /api/manutencoes-excecoes/{id}/aprovar?token={token}
GET /api/manutencoes-excecoes/{id}/recusar?token={token}
```

### Decidir manutencao

```http
POST /api/manutencoes-excecoes/{id}/decidir
```

Normalmente essa rota e chamada pela tela HTML aberta pelo link do email.

Configuracoes necessarias na API:

```json
{
  "MaintenanceApproval": {
    "AdminEmail": "manutencao@empresa.com.br",
    "PublicBaseUrl": "https://api.cipolatti.com.br:5000",
    "AdValidationUrl": "https://ad-local/validar",
    "AdValidationApiKey": "chave-opcional"
  }
}
```

Em servidor Linux, prefira configurar por variaveis de ambiente no `api.env`:

```text
MaintenanceApproval__AdminEmail=manutencao@empresa.com.br
MaintenanceApproval__PublicBaseUrl=https://api.cipolatti.com.br:5000
MaintenanceApproval__AdValidationUrl=https://ad-local/validar
MaintenanceApproval__AdValidationApiKey=chave-opcional
MissingPointingAlert__Enabled=true
MissingPointingAlert__OperationalEmail=operacional@empresa.com.br
MissingPointingAlert__Hour=7
MissingPointingAlert__Minute=0
MissingPointingAlert__TimeZoneId=America/Sao_Paulo
MissingPointingAlert__TargetDayOffset=0
```

---

## 10. Solicitacoes de ajuste

### Ajuste de localizacao

```http
POST /api/solicitacoes-ajuste
Authorization: Bearer {token}
```

### Minhas solicitacoes de localizacao

```http
GET /api/solicitacoes-ajuste/minhas
Authorization: Bearer {token}
```

### Aprovar ou recusar localizacao

```http
POST /api/solicitacoes-ajuste/{id}/aprovar
POST /api/solicitacoes-ajuste/{id}/recusar
```

### Ajuste de batida

```http
POST /api/solicitacoes-ajuste-batida
Authorization: Bearer {token}
```

Corpo exemplo:

```json
{
  "apontamento_id": "id-apontamento",
  "data_ajuste": "2026-04-23",
  "hora_ajuste": "03:00",
  "motivo": "Integrante saiu apos a virada do dia."
}
```

### Minhas solicitacoes de batida

```http
GET /api/solicitacoes-ajuste-batida/minhas
Authorization: Bearer {token}
```

### Aprovar ou recusar batida

```http
POST /api/solicitacoes-ajuste-batida/{id}/aprovar
POST /api/solicitacoes-ajuste-batida/{id}/recusar
```

---

## 11. Envio de relatorio por email

```http
POST /api/apontamentos/enviar-email
Authorization: Bearer {token}
```

O relatorio e enviado em XLSX anexo.

Corpo exemplo:

```json
{
  "email": "usuario@empresa.com.br",
  "cliente_id": "id-cliente",
  "data_inicio": "2026-04-01",
  "data_fim": "2026-04-30"
}
```

---

## 12. Health check

```http
GET /api/health
```

Use para testar se a API esta ativa.

Exemplo:

```powershell
Invoke-RestMethod "https://api.cipolatti.com.br:5000/api/health"
```

---

## 13. View operacional no banco

A API cria automaticamente a view:

```sql
vw_resumo_apontamentos_operacional
```

Ela entrega para a equipe operacional os dados do resumo de apontamentos, em uma linha por usuario, cliente, data operacional e integrante.

Campos principais:

- `usuario_id`, `usuario_nome`, `usuario_email`
- `responsavel_id`, `responsavel_nome`, `responsavel_email`
- `cliente_id`, `cliente_id_aprovado`, `cliente_sigla`, `cliente_nome`
- `data_apontamento`, `data_apontamento_br`
- `integrante_id`, `integrante_nome`, `integrante_cpf`
- `funcao`, `entrada`, `saida`, `entrada_hora`, `saida_hora`
- `total_minutos`, `total_horas`
- `quantidade_batidas`, `batidas_impares`
- `valor_diaria`, `valor_aprovado`, `valor_nao_aprovado`
- `localizacao_status`
- `fase`, `dia_extra`, `funcao_extra`
- `cronograma_status`, `manutencao_status`
- `status_resumo`
- `total_pessoas_dia`, `valor_aprovado_dia`, `valor_nao_aprovado_dia`

Exemplo para consultar o resumo de um periodo:

```sql
select *
from vw_resumo_apontamentos_operacional
where data_apontamento between date '2026-04-01' and date '2026-04-30'
order by cliente_sigla, data_apontamento, integrante_nome;
```

Exemplo para consultar pendencias:

```sql
select *
from vw_resumo_apontamentos_operacional
where status_resumo <> 'aprovado'
order by data_apontamento desc, cliente_sigla, integrante_nome;
```

Exemplo para resumo diario por cliente:

```sql
select distinct
  cliente_sigla,
  cliente_nome,
  data_apontamento,
  total_pessoas_dia,
  valor_aprovado_dia,
  valor_nao_aprovado_dia
from vw_resumo_apontamentos_operacional
order by data_apontamento desc, cliente_sigla;
```

Regras aplicadas:

- A data operacional usa o inicio da jornada.
- Jornadas sao separadas quando ha intervalo maior que 18 horas no mesmo usuario/cliente.
- Batidas impares nao entram no total de pessoas nem no valor aprovado.
- O valor so entra como aprovado quando localizacao, cronograma e manutencao estao aprovados.
- Pendencias de localizacao, dia extra, funcao extra e manutencao aparecem nos campos de status.
- Quando o apontamento e feito por usuario vinculado, os totais diarios sao consolidados pelo `responsavel_id` do usuario master.

A API tambem cria uma segunda view consolidada por responsavel, cliente e dia:

```sql
vw_resumo_apontamentos_dia_responsavel
```

Ela traz os campos do resumo diario:

- `responsavel_id`, `responsavel_nome`, `responsavel_email`
- `cliente_id`, `cliente_id_aprovado`, `cliente_sigla`, `cliente_nome`
- `data_apontamento`, `data_apontamento_br`
- `total_pessoas`
- `total_horas`
- `valor_aprovado`
- `valor_nao_aprovado`
- `total_valor`
- `possui_ajustes`
- `possui_dia_extra`
- `possui_funcao_extra`
- `possui_ajuste_localizacao`
- `possui_excecao_cronograma`
- `possui_excecao_manutencao`
- `status_resumo`
- `total_integrantes_com_apontamento`
- `total_integrantes_aprovados`
- `total_integrantes_nao_aprovados`

Exemplo:

```sql
select *
from vw_resumo_apontamentos_dia_responsavel
where data_apontamento between date '2026-04-01' and date '2026-04-30'
order by responsavel_nome, cliente_sigla, data_apontamento;
```

A view abaixo tem o mesmo formato do arquivo `resumo-apontamentos.xlsx`, adicionando o responsavel:

```sql
vw_resumo_apontamentos_relatorio
```

Campos:

- `responsavel_id`
- `responsavel_nome`
- `cliente`
- `data`
- `data_br`
- `integrante`
- `funcao`
- `entrada`
- `saida`
- `total_de_horas`
- `valor`
- `status_localizacao`
- `fase`
- `dia_extra`
- `funcao_extra`
- `status_cronograma`
- `status_manutencao`

Exemplo:

```sql
select *
from vw_resumo_apontamentos_relatorio
where data between date '2026-04-01' and date '2026-04-30'
order by responsavel_nome, cliente, data, integrante;
```

Para identificar dias previstos no cronograma em que o responsavel nao enviou apontamento, use:

```sql
vw_cronograma_dias_sem_apontamento
```

Campos principais:

- `responsavel_id`
- `responsavel_nome`
- `responsavel_email`
- `cliente_id`
- `cliente_id_aprovado`
- `cliente_sigla`
- `cliente_nome`
- `fase_id`
- `fase`
- `data_cronograma`
- `data_cronograma_br`
- `funcoes_previstas`
- `total_funcoes_previstas`
- `status_envio`

Exemplo:

```sql
select *
from vw_cronograma_dias_sem_apontamento
where data_cronograma between date '2026-04-01' and date '2026-04-30'
order by responsavel_nome, cliente_sigla, data_cronograma, fase;
```

Essa view considera apenas dias do cronograma ate a data atual. O responsavel entra na verificacao quando esta vinculado ao cliente em `user_clientes` ou quando ja possui historico de apontamentos naquele cliente.

---

## 14. Configuracoes importantes da API

Variaveis comuns em producao:

```text
ASPNETCORE_ENVIRONMENT=Production
ConnectionStrings__Postgres=Host=localhost;Port=5432;Database=ponto_biometrico;Username=postgres;Password=senha
Jwt__Secret=uma-chave-grande-e-forte
Email__Enabled=true
Email__FromAddress=exponto@empresa.com.br
Email__AdminAddress=admin@empresa.com.br
Email__Smtp__Host=smtp.empresa.com.br
Email__Smtp__Port=587
Email__Smtp__UserName=usuario
Email__Smtp__Password=senha
Email__Smtp__EnableSsl=true
MaintenanceApproval__AdminEmail=manutencao@empresa.com.br
MaintenanceApproval__PublicBaseUrl=https://api.cipolatti.com.br:5000
MaintenanceApproval__AdValidationUrl=https://ad-local/validar
MaintenanceApproval__AdValidationApiKey=chave-opcional
```

Para systemd, coloque essas variaveis no arquivo `api.env` e referencie no service:

```ini
EnvironmentFile=/opt/exponto/api/api.env
```

---

## 15. Observacoes de compatibilidade

- Novas integracoes devem usar `fase`, nao `sigla`, em cronograma.
- Funcoes do cronograma devem usar nome/base da funcao, nao `funcao_id` do usuario.
- MANUTENCAO pode ser cadastrada em dias isolados.
- Apontamentos pendentes de dia extra, funcao extra ou manutencao nao devem entrar como valor aprovado ate decisao.
- O aplicativo busca os status atualizados pela sincronizacao.
