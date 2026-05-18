# Checklist LGPD do exPonto

Este checklist foi montado para o sistema exPonto considerando o uso de:

- biometria facial;
- geolocalizacao;
- armazenamento offline no dispositivo;
- autenticacao por usuario e dispositivo;
- sincronizacao com API e envio de e-mails.

Legenda:

- `OK`: existente no projeto atual
- `PARCIAL`: existe, mas precisa amadurecer ou formalizar
- `FALTA`: ainda nao implementado ou nao formalizado

## 1. Governanca e Base Legal

- `FALTA` Definir e documentar a base legal de cada operacao de tratamento
- `FALTA` Definir formalmente quem e o controlador e quem e o operador
- `FALTA` Nomear encarregado/canal de contato LGPD
- `FALTA` Publicar canal para exercicio dos direitos do titular
- `PARCIAL` Criar politica de privacidade especifica do sistema
- `PARCIAL` Criar politica de retencao e descarte de dados
- `PARCIAL` Criar procedimento formal de incidente de seguranca
- `PARCIAL` Criar fluxo formal para atendimento de solicitacoes do titular

## 2. Documentacao e Accountability

- `PARCIAL` Inventario formal de dados pessoais tratados
- `PARCIAL` RIPD para biometria facial e geolocalizacao
- `PARCIAL` Documentacao funcional do sistema
- `PARCIAL` Registro tecnico das operacoes em banco e logs

## 3. Seguranca da Informacao

- `OK` Sessao autenticada com token e controle de dispositivo
- `OK` Uso de SecureStore para token e identificador de dispositivo
- `OK` Criptografia do banco SQLite offline com SQLCipher
- `PARCIAL` Protecao de dados sensiveis no dispositivo
- `PARCIAL` Politica de rotacao de segredos e credenciais
- `FALTA` Segregacao formal de acesso administrativo
- `PARCIAL` Revisao de logs para evitar exposicao de dados sensiveis

## 4. Biometria e Dados Sensiveis

- `OK` Uso de face encoding/template biometrico
- `PARCIAL` Persistencia de biometria facial em formato bruto/base64 apenas para compatibilidade legada
- `PARCIAL` Reducao do armazenamento da biometria crua ao minimo necessario
- `PARCIAL` Definicao tecnica inicial do prazo de retencao e descarte
- `FALTA` Processo formal de exclusao de biometria quando nao mais necessaria

## 5. Geolocalizacao

- `PARCIAL` Geolocalizacao usada de forma funcional e vinculada ao apontamento
- `FALTA` Documento explicando finalidade, retencao e compartilhamento da localizacao
- `FALTA` Definicao formal de quando a geolocalizacao deixa de ser necessaria

## 6. Direitos do Titular

- `FALTA` Confirmacao de existencia de tratamento
- `FALTA` Acesso aos dados do titular
- `FALTA` Correcao de dados
- `FALTA` Eliminacao/bloqueio quando cabivel
- `FALTA` Informacao sobre compartilhamento
- `FALTA` Processo de resposta com prazo e responsavel definido

## 7. Contratos e Terceiros

- `FALTA` Lista formal de operadores/fornecedores
- `FALTA` Clausulas contratuais de protecao de dados
- `FALTA` Registro de compartilhamento com hospedagem, SMTP e infraestrutura

## 8. Situacao Atual Resumida

### O que ja ajuda

- autenticacao com token;
- recuperacao de senha por e-mail;
- controle de dispositivo;
- armazenamento protegido de token via SecureStore;
- uso de template biometrico no reconhecimento;
- banco offline criptografado com SQLCipher;
- sanitizacao da biometria crua no app;
- API sem retorno de biometria facial nas respostas normais;
- limpeza automatica de sessoes, codigos e ajustes antigos;
- rascunho operacional de incidente de seguranca;
- rascunho operacional de atendimento ao titular;
- dados offline locais para operacao sem internet.

### O que preocupa mais hoje

- necessidade de rotacionar segredos reais ja usados anteriormente;
- definicao formal de prazos e aprovacao juridica da retencao;
- armazenamento de biometria facial bruta ainda pode chegar por clientes legados;
- ausencia de politica de privacidade e canal LGPD;
- ausencia de RIPD e politica de retencao.

## 9. Ordem de Prioridade Recomendada

1. Rotacionar segredos e validar ambiente de producao
2. Criar inventario de dados e base legal por operacao
3. Finalizar politica de privacidade
4. Finalizar RIPD
5. Formalizar retencao e descarte com aprovacao juridica
6. Eliminar de vez a biometria crua dos clientes legados
7. Criar processo de incidente e atendimento ao titular
