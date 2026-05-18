# RIPD do exPonto - Rascunho Inicial

> Relatorio de Impacto a Protecao de Dados Pessoais. Documento preliminar para refinamento tecnico e juridico.

## 1. Escopo

Este RIPD preliminar cobre os principais tratamentos do exPonto:

- autenticacao do usuario;
- vinculacao e bloqueio de dispositivo;
- cadastro e sincronizacao de integrantes;
- captura e comparacao de biometria facial;
- coleta de geolocalizacao para apontamento;
- armazenamento offline no dispositivo;
- sincronizacao de apontamentos com a API;
- envio de e-mails operacionais.

## 2. Dados tratados

### Dados comuns

- nome;
- e-mail;
- CPF;
- funcao;
- historico de jornada;
- geolocalizacao;
- identificador de dispositivo;
- status de aprovacao e ajuste.

### Dados sensiveis

- biometria facial;
- face encoding/template biometrico vinculado a pessoa natural.

## 3. Finalidades

- identificar usuarios e integrantes;
- validar apontamentos;
- permitir operacao offline;
- reduzir fraude operacional;
- permitir auditoria e aprovacao de excecoes;
- permitir recuperacao de acesso e notificacoes.

## 4. Fluxo resumido do tratamento

1. Usuario acessa o aplicativo
2. App autentica com a API
3. Dados necessarios sao sincronizados para uso offline
4. Integrante e identificado por biometria facial no dispositivo
5. App coleta localizacao e registra o apontamento
6. Apontamento e sincronizado posteriormente com a API
7. Ajustes e aprovacoes podem ser tratados por e-mail e na API

## 5. Riscos principais identificados

### Risco 1: exposicao de biometria facial

Descricao:
armazenamento ou sincronizacao de biometria facial bruta aumenta o impacto de vazamento.

Impacto:
alto.

Mitigacao desejada:

- reduzir o uso de biometria crua;
- privilegiar template biometrico;
- definir descarte da imagem original;
- reforcar criptografia local e em transito.

Mitigacao ja implementada:

- app deixou de persistir biometria facial bruta do integrante;
- app passou a persistir principalmente `face_encoding`;
- API deixou de retornar `biometria_facial` nas respostas normais;
- API passou a descartar biometria facial em create/update quando o encoding ja existe;
- limpeza automatica remove biometria facial antiga quando ha `face_encoding`.

### Risco 2: exposicao de geolocalizacao

Descricao:
historico de localizacao pode revelar rotina e deslocamento de pessoas.

Impacto:
alto.

Mitigacao desejada:

- restringir acesso administrativo;
- manter geolocalizacao somente quando necessaria;
- definir retencao;
- documentar finalidade com clareza.

### Risco 3: perda ou roubo do dispositivo

Descricao:
o app opera offline e guarda dados localmente.

Impacto:
alto.

Mitigacao desejada:

- criptografia do banco local;
- protecao de dados sensiveis por armazenamento seguro;
- limpeza remota/logica em dispositivo bloqueado;
- reduzir persistencia de dados alem do necessario.

Mitigacao ja implementada:

- banco SQLite local criptografado com SQLCipher;
- chave de criptografia guardada no SecureStore;
- limpeza local ao detectar dispositivo bloqueado;
- purga automatica de historico e pendencias sincronizadas antigas.

### Risco 4: uso indevido de credenciais ou segredos tecnicos

Descricao:
segredos em arquivo versionado ou segredo JWT fraco podem comprometer a seguranca.

Impacto:
alto.

Mitigacao desejada:

- usar variaveis de ambiente;
- secret manager;
- rotacao de credenciais;
- revisao de historico de repositorio.

### Risco 5: falta de transparencia ao titular

Descricao:
ausencia de politica de privacidade, base legal formal e canal LGPD.

Impacto:
medio a alto.

Mitigacao desejada:

- politica de privacidade;
- canal do encarregado;
- processo de atendimento ao titular;
- inventario de dados.

## 6. Medidas existentes

- autenticacao por token;
- controle de dispositivo;
- uso de SecureStore para token e device id;
- validacao biometrica offline;
- banco offline criptografado;
- sincronizacao manual;
- trilha operacional em banco;
- recuperacao de senha por codigo;
- limpeza automatica de retencao na API;
- purga automatica de cache sincronizado no app.

## 7. Medidas recomendadas

- concluir eliminacao da biometria crua em clientes legados;
- politica formal de retencao e descarte;
- politica de privacidade publicada;
- inventario de dados aprovado;
- canal do encarregado;
- plano de resposta a incidente;
- revisao de segredos e configuracao segura.

## 8. Analise de necessidade e proporcionalidade

Os tratamentos do exPonto possuem justificativa operacional clara, sobretudo para controle de jornada em campo e mitigacao de fraude. Ainda assim, por envolverem biometria e geolocalizacao, exigem protecao reforcada, minimizacao e documentacao detalhada, para que o tratamento permaneca proporcional a finalidade.

## 9. Encaminhamentos

1. Validar base legal por tratamento
2. Aprovar politica de privacidade
3. Aprovar politica de retencao
4. Formalizar os prazos de descarte ja implementados
5. Revisar armazenamento de biometria crua em clientes legados
6. Publicar canal de atendimento LGPD
7. Formalizar resposta a incidente
