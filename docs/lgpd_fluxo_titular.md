# Fluxo de Atendimento ao Titular - exPonto

> Rascunho operacional. Precisa ser validado com juridico e com o responsavel pelo canal LGPD.

## 1. Objetivo

Definir um fluxo minimo para receber, registrar, analisar e responder solicitacoes de titulares de dados pessoais relacionadas ao exPonto.

## 2. Canais de entrada

O sistema deve ter pelo menos um canal formal para recebimento de solicitacoes, por exemplo:

- e-mail do encarregado;
- formulario web;
- canal interno oficial da empresa.

## 3. Tipos de solicitacao esperados

O titular pode solicitar, quando cabivel:

- confirmacao de existencia de tratamento;
- acesso aos dados;
- correcao de dados incompletos ou incorretos;
- informacao sobre compartilhamento;
- revisao de dados vinculados ao tratamento;
- bloqueio, anonimizaçao ou eliminaçao, quando juridicamente possivel.

## 4. Etapas do atendimento

### Etapa 1 - Recebimento

Registrar:

- data e hora;
- nome do solicitante;
- canal de origem;
- tipo de pedido;
- dados de contato;
- descricao livre do pedido.

### Etapa 2 - Validacao de identidade

Antes de responder com dados pessoais:

- confirmar identidade do titular;
- confirmar vinculo com o cadastro consultado;
- quando necessario, solicitar informacoes adicionais.

Sem validacao minima, nao fornecer dados sensiveis nem historico detalhado.

### Etapa 3 - Classificacao

Definir:

- se o pedido e de usuario do app ou de integrante;
- se envolve dado sensivel;
- se depende de area tecnica;
- se depende de analise juridica;
- se ha impedimento legal para atender integralmente.

### Etapa 4 - Levantamento

O time responsavel deve identificar, no minimo:

- dados cadastrais do usuario;
- historico de apontamentos vinculado;
- dados de dispositivo;
- solicitacoes de ajuste;
- dados biometricos vinculados;
- compartilhamentos com SMTP ou infraestrutura, quando relevante.

### Etapa 5 - Resposta

A resposta deve:

- ser clara e objetiva;
- limitar-se aos dados do titular validado;
- indicar eventuais limites legais ou contratuais;
- registrar a data de conclusao.

## 5. Regras praticas para o exPonto

### Confirmacao de tratamento

Informar se o exPonto trata dados do titular e em quais categorias gerais:

- cadastro;
- autenticacao;
- jornada/apontamentos;
- geolocalizacao;
- biometria/template;
- dispositivo;
- comunicacoes por e-mail.

### Acesso

Quando cabivel, consolidar:

- dados cadastrais;
- clientes vinculados;
- funcoes;
- apontamentos;
- ajustes de localizacao;
- ajustes de batida;
- dados de dispositivo autorizados;
- existencia de template biometrico.

### Correcao

Pedidos de correcao devem ser encaminhados para:

- usuario: ajuste cadastral na base do usuario;
- integrante: ajuste do cadastro do integrante vinculado;
- jornada: tratar como ajuste operacional, nao como simples edicao direta.

### Eliminacao ou bloqueio

Antes de excluir, validar:

- se ha obrigacao legal ou contratual de guarda;
- se o dado ainda e necessario para auditoria ou seguranca;
- se a exclusao compromete apontamentos ja registrados.

Em biometria, o caminho preferencial e:

- remover biometria crua quando existente;
- manter apenas o minimo necessario;
- excluir o template quando juridicamente cabivel e operacionalmente autorizado.

## 6. Prazo interno sugerido

Prazo operacional sugerido para primeira resposta:

- ate 5 dias uteis para confirmar recebimento e classificar;
- ate 15 dias uteis para resposta consolidada, salvo maior complexidade.

Esse prazo deve ser validado juridicamente pela organizacao.

## 7. Registro minimo de cada solicitacao

Cada atendimento deve registrar:

- identificador interno;
- nome do titular;
- tipo do pedido;
- data de entrada;
- responsavel;
- areas consultadas;
- decisao final;
- data de resposta;
- justificativa em caso de atendimento parcial ou negativa.

## 8. Dependencias para formalizacao

Este fluxo ainda depende de:

- definicao do encarregado/canal oficial;
- validacao juridica do prazo;
- definicao do formato padrao de resposta;
- definicao de quem aprova casos de exclusao de biometria e historico.
