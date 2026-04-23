# Manual de Utilizacao do exPonto

## 1. Objetivo do Aplicativo

O exPonto foi criado para registrar o ponto de equipes externas em campo, mesmo quando o dispositivo estiver sem internet. O aplicativo trabalha com clientes autorizados, integrantes cadastrados, verificacao por biometria facial offline, GPS e sincronizacao manual com a API.

## 2. Primeiro Acesso

1. Abra o aplicativo instalado no dispositivo.
2. Informe o e-mail e a senha recebidos por e-mail.
3. Caso seja o primeiro acesso, troque a senha temporaria.
4. Aguarde o carregamento dos dados iniciais.
5. Sincronize as informacoes necessarias nas abas do aplicativo.

Observacao: o login depende da API. Depois do primeiro acesso, o aplicativo consegue consultar os dados locais mesmo offline.

## 3. Controle de Dispositivo

Cada usuario fica vinculado ao dispositivo utilizado. Se o usuario acessar em um novo dispositivo, o dispositivo anterior pode ser bloqueado. Ao voltar para um dispositivo bloqueado, o aplicativo limpa os dados locais e sincroniza novamente com os dados vindos da API.

## 4. Aba Ponto

A aba Ponto e usada para registrar entrada e saida dos integrantes.

Passo a passo:

1. Verifique se o GPS esta ativo.
2. Aguarde o aplicativo carregar os clientes proximos.
3. Selecione o cliente correto.
4. Posicione o rosto do integrante na camera.
5. O aplicativo faz a verificacao facial offline.
6. Ao identificar o integrante, o ponto e registrado.
7. O apontamento fica salvo no dispositivo ate a sincronizacao.

Regras importantes:

- A verificacao facial e feita offline no dispositivo.
- O apontamento pode ser feito mesmo sem internet.
- O cliente precisa estar dentro do raio definido, salvo quando houver ajuste de localizacao pendente.
- A sincronizacao do ponto nao acontece automaticamente na tela Ponto.

## 5. Aba Integrantes

A aba Integrantes permite gerenciar os integrantes da equipe no dispositivo.

Funcoes disponiveis:

- Cadastrar integrante.
- Editar integrante.
- Excluir integrante.
- Capturar biometria facial.
- Recapturar biometria facial.
- Visualizar se o integrante possui biometria cadastrada.
- Visualizar indicacao quando o integrante esta presente/no ponto.
- Sincronizar integrantes e apontamentos.

Como cadastrar biometria:

1. Abra a aba Integrantes.
2. Toque no icone de camera ou biometria do integrante.
3. Enquadre o rosto de frente, com boa iluminacao.
4. Capture a imagem.
5. O aplicativo gera a biometria facial localmente.
6. Sincronize quando houver internet.

Observacao: a biometria fica armazenada localmente para permitir validacao offline com melhor desempenho.

## 6. Sincronizacao de Integrantes e Apontamentos

Na aba Integrantes, o botao de sincronizacao envia e recebe:

- Integrantes cadastrados ou alterados no dispositivo.
- Biometrias dos integrantes.
- Apontamentos realizados offline.
- Apontamentos ja existentes na API para o usuario.

Se a API estiver offline ou o dispositivo estiver sem internet, o aplicativo informa o problema e mantem os dados salvos localmente.

## 7. Aba Clientes

A aba Clientes mostra os clientes autorizados e os historicos de apontamento.

Recursos:

- Listar clientes.
- Filtrar por nome, sigla, codigo ou endereco.
- Mostrar endereco com base nas coordenadas.
- Destacar clientes que possuem apontamentos.
- Mostrar apontamentos do dia.
- Mostrar pendencias.
- Consultar historico por dia.
- Consultar resumo por integrante.
- Exibir valores aprovados e nao aprovados.
- Solicitar ajuste de localizacao.
- Solicitar ajuste de batida impar.

## 8. Historico e Resumo do Cliente

Ao tocar em um cliente, o aplicativo mostra os dias com apontamentos.

Para cada dia, e possivel consultar:

- Quantidade de pessoas.
- Total de tempo.
- Total de diarias.
- Valor aprovado.
- Valor nao aprovado.
- Entrada e saida por integrante.
- Status da localizacao.

Somente apontamentos aprovados entram no valor aprovado.

## 9. Ajuste de Localizacao

Quando o cliente estiver com coordenada incorreta, o usuario pode solicitar ajuste.

Passo a passo:

1. Abra a aba Clientes.
2. Localize o cliente.
3. Toque em Ajustar Localizacao.
4. Use a localizacao atual ou informe latitude e longitude.
5. Informe o motivo, se necessario.
6. Envie a solicitacao.

Depois disso:

- O admin recebe um e-mail com botoes de aprovar ou recusar.
- Se aprovado, a nova localizacao e aplicada.
- Se recusado, a localizacao original permanece.
- O app recebe a atualizacao na sincronizacao de Clientes.

## 10. Batidas Impares

Batida impar acontece quando a jornada fica incompleta. Exemplos:

- O integrante registrou entrada, mas nao registrou saida.
- O integrante registrou tres batidas.
- Ficou faltando uma entrada ou uma saida em uma jornada com pausa.

Nesses casos:

- A jornada fica pendente.
- O valor nao e computado como aprovado.
- O usuario precisa solicitar ajuste ao administrador.

## 11. Solicitar Ajuste de Batida Impar

As pendencias aparecem na aba Clientes, no bloco Pendencias de batida.

Passo a passo:

1. Abra a aba Clientes.
2. Localize o bloco Pendencias de batida.
3. Escolha o integrante pendente.
4. Toque em Ajustar.
5. Informe a data.
6. Informe o horario correto.
7. Informe o motivo, se necessario.
8. Envie para o admin.

Depois disso:

- A API registra a solicitacao como pendente.
- O admin recebe um e-mail com botoes de aprovar ou recusar.
- Se aprovado, a API cria a batida faltante.
- Na proxima sincronizacao, o app recebe a batida criada.
- Se recusado, a solicitacao aparece na aba Recusados.

## 12. Aba Recusados

A aba Recusados mostra os ajustes de batida que foram recusados pelo administrador.

Ela exibe:

- Cliente.
- Integrante.
- Tipo de batida solicitada.
- Data e hora solicitadas.
- Data da decisao.
- Motivo informado pelo usuario.

Use o botao Atualizar para consultar novamente a API.

## 13. Aba Configuracoes

A aba Configuracoes concentra informacoes da conta e acoes administrativas do usuario.

Recursos:

- Visualizar dados do usuario.
- Sincronizar funcoes.
- Enviar resumo de apontamentos por e-mail.
- Sair do aplicativo.

O envio por e-mail gera um arquivo XLSX em anexo com os apontamentos sincronizados.

## 14. Regras de Jornada

O sistema considera a data da primeira batida como a data da jornada.

Exemplos:

- Entrada 22:00 e saida 06:00: a jornada pertence ao dia da entrada.
- Entrada 22:00, saida 01:00, entrada 02:00, saida 06:00: a jornada continua pertencendo ao dia da primeira entrada.
- Se um integrante chegar atrasado depois da meia-noite, mas a equipe iniciou no dia anterior, a jornada deve ser tratada como parte do dia original quando ajustada.

## 15. Boas Praticas de Uso

- Sincronize clientes antes de iniciar uma operacao em campo.
- Mantenha a biometria dos integrantes atualizada.
- Verifique se o GPS esta ativo.
- Evite capturar biometria em baixa iluminacao.
- Sincronize integrantes e apontamentos ao final do dia.
- Consulte a aba Clientes para conferir pendencias.
- Consulte a aba Recusados para acompanhar ajustes negados.

## 16. Problemas Comuns

Sem conexao com a API:

- Verifique internet.
- Verifique se a API esta online.
- Verifique se o endereco da API no aplicativo esta correto.

Rosto nao identificado:

- Melhore a iluminacao.
- Enquadre o rosto de frente.
- Recapture a biometria do integrante.

Cliente nao aparece:

- Sincronize a aba Clientes.
- Verifique se o cliente esta autorizado.
- Verifique coordenadas e raio.

Batida nao entra no valor aprovado:

- Verifique se ha batida impar.
- Verifique se a localizacao esta pendente.
- Verifique se o apontamento foi sincronizado.

