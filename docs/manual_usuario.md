# Manual do Usuario - ExPonto

Aplicativo para controle de ponto eletronico de equipe externa, com funcionamento offline, reconhecimento facial, geolocalizacao, sincronizacao com API, aprovacoes e controle por cronograma.

---

## 1. Visao geral

O ExPonto permite registrar entrada e saida de integrantes em clientes externos. O aplicativo trabalha com dados locais no aparelho e sincroniza com a API quando houver internet.

Principais recursos:

- Registro de ponto por reconhecimento facial.
- Controle por localizacao do cliente.
- Cadastro e recaptura de biometria facial.
- Funcionamento offline para apontamentos.
- Sincronizacao de integrantes, clientes, funcoes, apontamentos e aprovacoes.
- Tela Meus Pontos com historico, resumo e envio por email.
- Solicitacao de ajuste de batida impar.
- Solicitacao de ajuste de localizacao.
- Consulta de apontamentos recusados.
- Controle de cronograma por fase: MONTAGEM, MANUTENCAO e DESMONTAGEM.
- Controle de dia extra, funcao extra e manutencao nao identificada.
- Usuario master e usuario vinculado.

---

## 2. Primeiro acesso

1. Abra o aplicativo ExPonto.
2. Informe usuario e senha.
3. Toque em Entrar.
4. Apos entrar, faca a primeira sincronizacao na aba Integrantes.

Se a API estiver offline ou sem conexao, o aplicativo informa que nao conseguiu conectar. Os dados ja sincronizados continuam disponiveis no aparelho.

---

## 3. Usuarios master e vinculados

O usuario master e o responsavel principal pelo apontamento. Ele recebe os integrantes, os apontamentos e as solicitacoes de ajuste.

O usuario vinculado pode ser usado quando a equipe precisa executar servico em outro local ao mesmo tempo, mas ainda vinculada ao master.

Regras principais:

- O vinculado recebe os integrantes do master.
- O master recebe os apontamentos feitos pelo vinculado.
- O master recebe tambem os ajustes de batida e localizacao.
- O botao Vincular fica na aba Integrantes, abaixo do icone de biometria do integrante.

---

## 4. Aba Ponto

Use a aba Ponto para registrar os apontamentos do dia.

Fluxo recomendado:

1. O aplicativo identifica sua localizacao atual.
2. Ele lista os clientes dentro do raio permitido.
3. Toque no cliente correto.
4. Posicione o rosto do integrante no centro da camera.
5. O app faz a verificacao facial automaticamente quando identifica um rosto.
6. Ao reconhecer o integrante, o ponto e registrado.

Observacoes importantes:

- O ponto nao deve ser disparado sem rosto detectado.
- Se nao reconhecer o integrante, recapture a biometria na aba Integrantes e sincronize.
- Se houver problema de internet, o apontamento fica salvo localmente para sincronizar depois.
- Batidas impares antigas saem da aba Ponto apos o horario limite configurado e ficam disponiveis em Meus Pontos para ajuste.

---

## 5. Biometria facial

Na aba Integrantes e possivel cadastrar ou atualizar a biometria facial.

Como cadastrar:

1. Abra a aba Integrantes.
2. Localize o integrante.
3. Toque no icone de biometria.
4. Enquadre o rosto de frente, com boa iluminacao.
5. Aguarde a captura.
6. Sincronize os integrantes e apontamentos.

Status do icone:

- Azul: biometria cadastrada.
- Laranja: precisa cadastrar ou recapturar biometria.
- Indicador de ponto: mostra quando o integrante esta em ponto aberto.

Boas praticas:

- Evite contra luz.
- Limpe a camera.
- Enquadre olhos, nariz e boca.
- Recapture se a confianca ficar baixa.

---

## 6. Aba Integrantes

Esta aba concentra:

- Lista de integrantes.
- Cadastro e recaptura de biometria.
- Botao Vincular.
- Sincronizacao de integrantes e apontamentos.
- Aviso quando houver apontamento pendente de sincronizacao.

Ao sincronizar, o aplicativo busca na API:

- Integrantes.
- Funcoes.
- Biometrias.
- Apontamentos.
- Aprovacoes e recusas de ajustes.

Se algum apontamento ainda nao foi enviado para a API, o app mostra aviso para o usuario.

---

## 7. Aba Clientes

A aba Clientes fica focada nos ajustes de localizacao.

Nesta tela voce pode:

- Consultar clientes.
- Filtrar clientes por texto.
- Solicitar ajuste de localizacao.
- Sincronizar clientes e aprovacoes de localizacao.

Quando uma localizacao e aprovada pela API, o status de localizacao pendente deve sair do aplicativo. Se for recusada, o cliente volta para a localizacao original.

---

## 8. Aba Meus Pontos

Meus Pontos concentra o historico e resumo dos apontamentos.

Nesta aba aparecem apenas clientes com apontamentos.

Dentro do cliente voce pode:

- Ver os dias com apontamentos.
- Abrir o detalhe do dia.
- Ver o resumo do dia.
- Ver status de ajustes.
- Solicitar ajuste de batida quando existir batida pendente.
- Enviar relatorio por email.

No detalhe do dia aparecem:

- Integrante.
- Funcao.
- Entrada.
- Saida.
- Status de localizacao.
- Status de ajuste de batida.
- Fase do cronograma.
- Dia extra.
- Funcao extra.
- Status de manutencao.

O resumo do dia considera apenas apontamentos com batidas pares. Batidas impares nao entram no total de pessoas nem no valor aprovado.

---

## 9. Ajuste de batida impar

Quando um integrante fica com batida impar, o usuario precisa solicitar ajuste.

Exemplo:

- Entrada: 22:00
- Pausa: 01:00
- Retorno: 02:00
- Saida: 06:00

O sistema considera o dia do primeiro apontamento. Se a equipe iniciou em 23/04 e saiu as 03:00 do dia 24/04, o ajuste continua pertencendo ao dia 23/04.

Na solicitacao de ajuste:

- Data deve ser selecionada no calendario.
- Hora deve ser informada no formato HH:mm.
- Motivo e obrigatorio.
- A hora nao pode ser menor que a entrada, considerando virada de dia.

Apos solicitar:

- O botao de ajuste some.
- O app mostra se esta aguardando aprovacao, aprovado ou recusado.
- O status e atualizado apos sincronizacao com a API.

---

## 10. Ajuste de localizacao

Use quando o cliente foi identificado fora do raio ou a localizacao precisa ser corrigida.

Na solicitacao:

- Informe o motivo.
- O motivo e obrigatorio.
- Envie para aprovacao.

Apos aprovacao:

- O cliente passa a usar a nova localizacao aprovada.
- O status de localizacao pendente e removido.

Se recusado:

- A localizacao original permanece.
- O motivo da recusa pode aparecer nas telas de acompanhamento.

---

## 11. Aba Recusados

A aba Recusados permite consultar apontamentos e solicitacoes recusadas.

Use o botao Atualizar para buscar os dados mais recentes. Ao finalizar, o aplicativo exibe alerta informando o resultado.

---

## 12. Cronograma de fases

O cronograma e cadastrado na API pela equipe operacional. O usuario do aplicativo nao informa manualmente a fase no momento do ponto.

Fases previstas:

- MONTAGEM.
- MANUTENCAO.
- DESMONTAGEM.

Ao sincronizar apontamentos, a API identifica automaticamente:

- A fase do apontamento pela data.
- Se o apontamento ocorreu em dia extra.
- Se a funcao excedeu o limite previsto para a fase.
- Se existe manutencao cadastrada para a data.

No resumo de apontamentos aparecem os campos:

- Fase.
- Dia Extra.
- Funcao Extra.
- Status de manutencao.

O valor do apontamento so aparece como aprovado quando as pendencias aplicaveis forem aprovadas.

---

## 13. Manutencao nao identificada

A fase MANUTENCAO pode ocorrer em dias nao consecutivos.

Quando um apontamento acontece apos a montagem e antes da desmontagem, mas nao existe manutencao cadastrada para aquela data, a API marca como manutencao nao identificada.

Neste caso:

1. O apontamento fica pendente.
2. A equipe de manutencao recebe email.
3. A equipe acessa o link de aprovacao ou recusa.
4. A tela pede login via AD local e motivo.
5. Se aprovado, a API cria a entrada de manutencao no cronograma.
6. Se recusado, o apontamento fica marcado como recusado.
7. O aplicativo recebe o status na proxima sincronizacao.

---

## 14. Envio por email

O envio de relatorio fica em Meus Pontos.

O aplicativo gera um arquivo XLSX em anexo para evitar email muito grande.

O arquivo contem:

- Sigla do cliente.
- Data.
- Integrante.
- Funcao.
- Entrada.
- Saida.
- Total de horas.
- Valor.
- Status de localizacao.
- Fase.
- Dia extra.
- Funcao extra.
- Status de manutencao.

---

## 15. Sincronizacao

Existem sincronizacoes principais:

- Integrantes e apontamentos: atualiza integrantes, funcoes, biometrias, apontamentos e status de aprovacoes.
- Clientes: atualiza clientes, localizacoes aprovadas e status de localizacao.

Boas praticas:

- Sincronize antes de iniciar o dia.
- Sincronize apos recapturar biometria.
- Sincronize ao final do dia para enviar apontamentos.
- Se estiver sem internet, continue usando o app e sincronize quando a conexao voltar.

---

## 16. Regras importantes de data

O dia do apontamento e definido pela primeira batida do periodo.

Exemplos:

- Entrada 22:00 e saida 06:00: pertence ao dia da entrada.
- Entrada 22:00, pausa 01:00, retorno 02:00 e saida 06:00: pertence ao dia da entrada.
- Equipe entrou 22:00 no dia 19/04 e um integrante chegou 00:01 do dia 20/04: o apontamento dele pode pertencer ao dia 19/04 quando estiver no mesmo contexto operacional.

Batidas impares nao sao computadas como aprovadas ate ajuste e aprovacao.

---

## 17. Configuracoes

Na aba Config ficam configuracoes gerais do aplicativo.

O endereco da API e definido no arquivo `.env` do app pela variavel:

```text
EXPO_PUBLIC_BACKEND_URL=https://seu-dominio-ou-ip:porta
```

Para alterar o endereco:

1. Edite o `.env`.
2. Gere um novo APK.
3. Instale novamente no dispositivo.

---

## 18. Solucao de problemas

API offline:

- O app deve informar falha de conexao.
- Dados locais continuam disponiveis.
- Tente sincronizar novamente quando a internet voltar.

Biometria nao reconhece:

- Recapture a biometria.
- Sincronize integrantes e apontamentos.
- Verifique iluminacao e enquadramento.

Apontamento nao aparece:

- Sincronize integrantes e apontamentos.
- Verifique se o usuario e master ou vinculado.
- Confira se o apontamento nao esta em Recusados.

Cliente sem endereco:

- Sincronize Clientes.
- Verifique se a API esta retornando latitude, longitude e endereco.

Valor nao aparece:

- Verifique se o apontamento foi aprovado.
- Verifique se nao existe dia extra, funcao extra, manutencao pendente ou batida impar.
