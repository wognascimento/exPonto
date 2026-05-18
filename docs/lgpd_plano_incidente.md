# Plano Operacional de Incidente de Seguranca - exPonto

> Documento operacional inicial. Precisa ser validado pela gestao, seguranca e juridico antes de virar procedimento oficial.

## 1. Objetivo

Estabelecer um fluxo minimo para identificar, registrar, avaliar, responder e comunicar incidentes de seguranca que possam afetar dados pessoais tratados pelo exPonto.

## 2. O que e considerado incidente

Sao exemplos de incidente no contexto do exPonto:

- vazamento de base PostgreSQL;
- exposicao de backup ou arquivo de configuracao com segredos;
- acesso indevido a dados de apontamento;
- uso indevido de conta administrativa;
- perda ou roubo de dispositivo com risco de exposicao local;
- falha de autenticacao que permita acesso nao autorizado;
- exposicao de biometria facial ou template biometrico;
- envio indevido de e-mails com dados pessoais para destinatario incorreto.

## 3. Classificacao inicial

### Severidade baixa

- incidente sem evidencia de exposicao real de dados pessoais;
- falha interna contida rapidamente;
- impacto operacional pequeno.

### Severidade media

- exposicao limitada de dados pessoais comuns;
- incidente com alcance restrito a um pequeno grupo;
- necessidade de bloqueio de acesso ou troca de credencial.

### Severidade alta

- exposicao de biometria, geolocalizacao, CPF ou grande volume de apontamentos;
- comprometimento de base de usuarios;
- acesso administrativo indevido;
- risco relevante aos titulares;
- possibilidade de comunicacao a titulares e ANPD.

## 4. Responsabilidades minimas

### Time tecnico

- conter o incidente;
- preservar evidencias;
- levantar causa tecnica;
- identificar escopo de dados afetados;
- corrigir vulnerabilidade.

### Responsavel operacional

- registrar o incidente;
- coordenar comunicacao interna;
- validar lista de usuarios/clientes impactados.

### Responsavel juridico/LGPD

- avaliar obrigacao de comunicacao;
- definir texto de comunicacao a titulares;
- apoiar decisao sobre reporte a ANPD.

## 5. Fluxo operacional

### Etapa 1 - Identificacao

Ao perceber um possivel incidente:

1. registrar data e hora;
2. registrar quem identificou;
3. descrever o evento observado;
4. indicar ambiente afetado: app, API, banco, e-mail, dispositivo ou infraestrutura.

### Etapa 2 - Contencao imediata

Adotar, conforme o caso:

- bloquear usuario ou dispositivo;
- revogar sessoes;
- trocar senha administrativa;
- remover segredo exposto;
- tirar endpoint do ar temporariamente;
- interromper sincronizacao afetada;
- restringir acesso a backups ou base comprometida.

### Etapa 3 - Preservacao de evidencias

Guardar:

- logs da API;
- horario do evento;
- identificadores tecnicos relevantes;
- prints, e-mails ou alertas relacionados;
- versao da aplicacao e ambiente afetado.

Nao apagar evidencias antes da analise tecnica inicial.

### Etapa 4 - Avaliacao de impacto

Responder, no minimo:

- houve dado pessoal envolvido?
- houve dado sensivel envolvido?
- quais categorias de titulares foram impactadas?
- quantos registros ou pessoas podem ter sido afetados?
- houve acesso, copia, alteracao, perda ou indisponibilidade?
- o incidente ainda esta ativo?

### Etapa 5 - Remediacao

Executar o que for necessario para reduzir risco recorrente:

- patch de codigo;
- rotacao de segredos;
- revogacao de token;
- limpeza de dados expostos;
- reforco de permissao;
- ajuste de retencao;
- nova versao do app ou da API.

### Etapa 6 - Decisao de comunicacao

Com base na avaliacao juridica e tecnica:

- comunicar apenas internamente;
- comunicar titulares afetados;
- comunicar ANPD, quando aplicavel;
- comunicar parceiro ou operador envolvido.

## 6. Informacoes minimas do registro do incidente

Cada incidente deve ter, no minimo:

- identificador interno;
- data/hora de deteccao;
- data/hora de contencao;
- sistema afetado;
- descricao resumida;
- categoria de dados possivelmente afetada;
- volume estimado;
- severidade;
- causa raiz;
- acao corretiva;
- decisao sobre comunicacao.

## 7. Gatilhos de atencao reforcada no exPonto

Devem ser tratados com prioridade alta:

- exposicao de `face_encoding` ou biometria facial;
- exposicao de geolocalizacao historica;
- vazamento de credenciais SMTP, banco ou JWT;
- retorno indevido de dados sensiveis pela API;
- falha de bloqueio de dispositivo;
- acesso nao autorizado a apontamentos de outro usuario.

## 8. Acoes tecnicas recomendadas apos incidente

- revisar logs e trilha de auditoria;
- rodar rotacao de credenciais;
- revisar politicas de retencao;
- publicar versao corrigida do app/API;
- revisar documentacao LGPD e RIPD;
- registrar licoes aprendidas.

## 9. Ponto pendente para formalizacao

Este plano ainda depende de:

- nomear responsaveis oficiais;
- definir SLA interno por severidade;
- criar modelo de comunicacao a titulares;
- criar modelo de registro central de incidente.
