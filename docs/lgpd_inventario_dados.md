# Inventario de Dados Pessoais do exPonto

Este documento e um inventario inicial dos dados tratados pelo exPonto. Ele deve ser revisado com as areas juridica, operacional e de seguranca.

## 1. Usuarios do Sistema

| Categoria | Dados | Finalidade | Local de armazenamento | Compartilhamento | Sensibilidade |
|---|---|---|---|---|---|
| Cadastro do usuario | nome, email | autenticacao, notificacoes, identificacao | API/PostgreSQL | SMTP | dado pessoal |
| Credenciais | hash de senha, codigo de reset, sessao, token | login, seguranca, recuperacao de acesso | API/PostgreSQL, SecureStore | nao aplicavel | dado pessoal |
| Dispositivo | device id, historico de vinculacao/bloqueio | controle de acesso por dispositivo | API/PostgreSQL, SecureStore | nao aplicavel | dado pessoal |

## 2. Integrantes

| Categoria | Dados | Finalidade | Local de armazenamento | Compartilhamento | Sensibilidade |
|---|---|---|---|---|---|
| Cadastro do integrante | nome, CPF, funcao | identificacao no apontamento e composicao da equipe | API/PostgreSQL, app/SQLite | sincronizacao API | dado pessoal |
| Biometria facial | face encoding/template; biometria facial bruta apenas em compatibilidade legada e sem retorno normal pela API | identificacao e validacao facial offline | API/PostgreSQL, app/SQLite criptografado | sincronizacao API | dado pessoal sensivel |

## 3. Apontamentos

| Categoria | Dados | Finalidade | Local de armazenamento | Compartilhamento | Sensibilidade |
|---|---|---|---|---|---|
| Registro de jornada | cliente, integrante, tipo, timestamp, funcao, valor, status | controle de ponto e calculo operacional | API/PostgreSQL, app/SQLite criptografado | e-mail do usuario/admin | dado pessoal |
| Validacoes | biometria verificada, liveness, dispositivo biometrico, sincronizacao offline | auditoria e antifraude | API/PostgreSQL, app/SQLite | admin e relatorios | dado pessoal sensivel quando vinculado a biometria |
| Geolocalizacao | latitude, longitude, dentro do raio, status de localizacao | validacao do local do apontamento | API/PostgreSQL, app/SQLite criptografado | admin e e-mail de ajuste | dado pessoal |

## 4. Clientes e Ajustes

| Categoria | Dados | Finalidade | Local de armazenamento | Compartilhamento | Sensibilidade |
|---|---|---|---|---|---|
| Clientes | nome, sigla, latitude, longitude, raio | validacao operacional do local | API/PostgreSQL, app/SQLite | app, admin | dado corporativo; pode se ligar a dado pessoal no uso |
| Ajuste de localizacao | localizacao atual, nova localizacao, motivo, status, aprovacao | tratar excecoes de raio/local | API/PostgreSQL, app/SQLite | admin por e-mail | dado pessoal quando vinculado ao usuario |
| Ajuste de batida | horario solicitado, motivo, status, aprovacao | corrigir batidas pendentes/pares | API/PostgreSQL, app/SQLite | admin por e-mail | dado pessoal |

## 5. Comunicacoes

| Categoria | Dados | Finalidade | Local de armazenamento | Compartilhamento | Sensibilidade |
|---|---|---|---|---|---|
| E-mail de boas-vindas | nome, email, links da loja, senha temporaria | onboarding do usuario | API/PostgreSQL, SMTP | provedor SMTP | dado pessoal |
| E-mail de ajuste | nome do usuario, cliente, localizacao, horarios, integrante, funcao, status | aprovacao/reprovacao administrativa | API/PostgreSQL, SMTP | provedor SMTP | dado pessoal |
| E-mail de resumo | dados de apontamento em xlsx | resumo operacional para o usuario | API/PostgreSQL, SMTP | provedor SMTP | dado pessoal |

## 6. Ambientes e Repositorios

### API

- PostgreSQL
- logs da aplicacao
- SMTP
- arquivos de configuracao
- limpeza automatica de retencao no startup da aplicacao

### App

- SecureStore
- SQLite local criptografado com SQLCipher
- cache de sincronizacao

## 7. Retencao tecnica implementada

### API

- sessoes expiradas antigas: expurgo automatico;
- codigos de reset expirados/consumidos antigos: expurgo automatico;
- dispositivos bloqueados antigos sem sessao ativa: expurgo automatico;
- solicitacoes de ajuste decididas e antigas: expurgo automatico.

### App

- apontamentos sincronizados antigos: purga automatica local;
- solicitacoes locais sincronizadas antigas: purga automatica local;
- mudancas de integrante ja sincronizadas e antigas: purga automatica local.

## 8. Pontos que precisam de definicao formal

- base legal por categoria de dado;
- prazo de retencao por categoria;
- criterio de descarte/anonimizacao;
- lista de operadores/fornecedores;
- responsavel por atender o titular;
- classificacao oficial de risco por tratamento.
