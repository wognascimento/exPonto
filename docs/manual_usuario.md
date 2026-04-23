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

A aba Clientes agora e dedicada aos ajustes de localizacao.

Recursos:

- Listar clientes autorizados.
- Filtrar clientes.
- Visualizar endereco com base nas coordenadas.
- Solicitar ajuste de localizacao.
- Consultar se a localizacao ficou pendente, aprovada ou recusada apos sincronizacao.

Observacao: o historico de apontamentos e o resumo do usuario ficam na aba Meus Pontos.

## 8. Ajuste de Localizacao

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

## 9. Aba Meus Pontos

A aba Meus Pontos concentra o historico de apontamentos do usuario.

Recursos:

- Mostrar apenas clientes que possuem apontamento.
- Filtrar por nome, sigla ou codigo.
- Consultar os dias com apontamento por cliente.
- Visualizar resumo do dia.
- Visualizar ajustes de batida no proprio dia.
- Enviar resumo de apontamentos por e-mail.

Na lista principal da aba Meus Pontos:

- aparecem somente clientes com historico;
- nao aparece localizacao, endereco nem raio;
- o acesso vai direto para o historico/resumo do cliente.

## 10. Historico e Resumo do Cliente

Ao tocar em um cliente na aba Meus Pontos, o aplicativo mostra os dias com apontamentos.

Para cada dia, e possivel consultar:

- Quantidade de pessoas com batidas pares.
- Valor aprovado.
- Valor nao aprovado.
- Indicacao de que o dia possui ajustes.

Ao entrar no dia:

- cada integrante mostra entrada, saida e tempo da jornada;
- o sistema informa o status da localizacao;
- quando houver batida impar, o aplicativo mostra o status do ajuste de batida;
- o Resumo do Dia mostra total de pessoas e total aprovado.

Somente apontamentos aprovados entram no valor aprovado.

## 11. Batidas Impares

Batida impar acontece quando a jornada fica incompleta. Exemplos:

- O integrante registrou entrada, mas nao registrou saida.
- O integrante registrou tres batidas.
- Ficou faltando uma entrada ou uma saida em uma jornada com pausa.

Nesses casos:

- A jornada fica pendente.
- O valor nao e computado como aprovado.
- O usuario precisa solicitar ajuste ao administrador.

## 12. Solicitar Ajuste de Batida Impar

O ajuste e feito dentro do dia do apontamento, na aba Meus Pontos.

Passo a passo:

1. Abra a aba Meus Pontos.
2. Selecione o cliente.
3. Entre no dia desejado.
4. Localize o integrante com batida pendente.
5. Toque em Ajustar batida.
5. Informe a data.
6. Informe o horario correto.
7. Informe o motivo obrigatoriamente.
8. Envie para o admin.

Depois disso:

- A API registra a solicitacao como pendente.
- O admin recebe um e-mail com botoes de aprovar ou recusar.
- Se aprovado, a API cria a batida faltante.
- Na proxima sincronizacao, o app recebe a batida criada.
- Se recusado, a solicitacao aparece na aba Recusados.

Status exibidos no dia do apontamento:

- Ajuste aguardando aprovacao.
- Ajuste aprovado.
- Ajuste recusado.

## 13. Aba Recusados

A aba Recusados mostra os ajustes de batida que foram recusados pelo administrador.

Ela exibe:

- Cliente.
- Integrante.
- Tipo de batida solicitada.
- Data e hora solicitadas.
- Data da decisao.
- Motivo informado pelo usuario.

Use o botao Atualizar para consultar novamente a API.

## 14. Envio por E-mail

O envio do resumo de apontamentos por e-mail agora fica na aba Meus Pontos.

O envio gera um arquivo XLSX em anexo com os apontamentos sincronizados.

## 15. Aba Configuracoes

A aba Configuracoes concentra informacoes da conta e sincronizacao de funcoes.

Recursos:

- Visualizar dados do usuario.
- Sincronizar funcoes.
- Sair do aplicativo.

## 16. Recuperacao de Senha

O aplicativo possui recuperacao de senha por e-mail.

Passo a passo:

1. Na tela de login, toque em Esqueceu a senha?
2. Informe o e-mail cadastrado.
3. O sistema envia um codigo de recuperacao por e-mail.
4. Abra a tela de redefinicao.
5. Informe o codigo recebido.
6. Digite a nova senha.
7. Confirme a nova senha.

Regras:

- o codigo possui validade limitada;
- apos redefinir a senha, as sessoes antigas sao encerradas;
- a nova senha deve seguir as regras de seguranca do aplicativo.

## 17. Regras de Jornada

O sistema considera a data da primeira batida como a data da jornada.

Exemplos:

- Entrada 22:00 e saida 06:00: a jornada pertence ao dia da entrada.
- Entrada 22:00, saida 01:00, entrada 02:00, saida 06:00: a jornada continua pertencendo ao dia da primeira entrada.
- Se um integrante chegar atrasado depois da meia-noite, mas a equipe iniciou no dia anterior, a jornada deve ser tratada como parte do dia original quando ajustada.

## 18. Boas Praticas de Uso

- Sincronize clientes antes de iniciar uma operacao em campo.
- Mantenha a biometria dos integrantes atualizada.
- Verifique se o GPS esta ativo.
- Evite capturar biometria em baixa iluminacao.
- Sincronize integrantes e apontamentos ao final do dia.
- Consulte a aba Meus Pontos para acompanhar ajustes e resumo.
- Consulte a aba Recusados para acompanhar ajustes negados.

## 19. Problemas Comuns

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

Nao recebi o codigo de recuperacao:

- Verifique se a API esta online.
- Verifique as configuracoes de e-mail da API.
- Confirme se o e-mail informado e o mesmo cadastrado no sistema.
- Verifique caixa de spam e lixo eletronico.
