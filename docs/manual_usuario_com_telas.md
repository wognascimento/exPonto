# Manual do Usuario com Telas - ExPonto

Este manual visual usa os prints reais do aplicativo para orientar a operacao em campo.

---

## 1. Login

![Tela Login](assets/manual-telas/Login.jpg)

Use esta tela para entrar no ExPonto.

Passos:

1. Informe o e-mail do usuario.
2. Informe a senha.
3. Toque em Entrar.
4. Se recebeu uma senha provisoria, o aplicativo podera solicitar a troca no primeiro acesso.

---

## 2. Ponto

![Tela Ponto](assets/manual-telas/Ponto.jpg)

Use esta tela para registrar entrada e saida dos integrantes.

Passos:

1. Verifique se a localizacao foi carregada.
2. Confira os clientes disponiveis dentro do raio.
3. Toque no cliente correto.
4. Posicione o rosto do integrante no centro da camera.
5. Aguarde a identificacao facial automatica.
6. O app registra o ponto quando o integrante for reconhecido.

Observacoes:

- Se nao existir cliente dentro do raio, aproxime-se do local de trabalho.
- O ponto nao deve disparar sem rosto detectado.
- Se o integrante nao for reconhecido, recapture a biometria em Integrantes e sincronize.

---

## 3. Integrantes

![Tela Integrantes](assets/manual-telas/Integrantes.jpg)

Use esta tela para consultar integrantes, cadastrar biometria, recapturar biometria e vincular usuario.

Passos principais:

1. Toque no icone de biometria para cadastrar ou recapturar o rosto.
2. Use o botao Vincular, abaixo do icone de biometria, quando precisar associar um usuario vinculado ao master.
3. Toque em sincronizar para atualizar integrantes, funcoes, biometrias e apontamentos.

Status esperados:

- Biometria azul: cadastrada.
- Biometria laranja: precisa cadastrar ou recapturar.
- Indicador de ponto: integrante com apontamento aberto.
- Aviso de pendencia: existe apontamento ainda nao sincronizado.

---

## 4. Clientes

![Tela Clientes](assets/manual-telas/Clientes.jpg)

Use esta tela para consultar clientes e solicitar ajustes de localizacao.

Passos:

1. Use a caixa de filtro para localizar o cliente.
2. Abra o cliente desejado.
3. Solicite ajuste de localizacao quando necessario.
4. Informe o motivo obrigatorio.
5. Sincronize Clientes para receber aprovacoes ou recusas.

Quando uma localizacao for aprovada, o status de localizacao pendente deve ser removido. Se for recusada, a localizacao original permanece.

---

## 5. Meus Pontos

![Tela Meus Pontos](assets/manual-telas/Meus Pontos.jpg)

Use esta tela para consultar historico, resumo, ajustes de batida e envio por email.

Regras:

- Mostra clientes que possuem apontamentos.
- Permite abrir o dia do apontamento.
- Mostra resumo do dia.
- Permite solicitar ajuste quando houver batida impar.
- Permite enviar relatorio XLSX por email.

No detalhe do dia aparecem:

- Nome do integrante.
- Funcao.
- Entrada.
- Saida.
- Status de localizacao.
- Status de ajuste de batida.
- Status de cronograma, quando aplicavel.

Regras de calculo:

- Batidas impares nao entram no total de pessoas.
- Batidas impares nao entram no valor aprovado.
- Quando ja existir ajuste aguardando aprovacao, o botao de ajuste some e aparece o status.
- Se aprovado ou recusado, o status aparece apos sincronizacao.

---

## 6. Ajuste de Batida

Use quando o integrante ficou com batida impar.

Campos:

- Data: selecionar no calendario.
- Hora: informar em HH:mm.
- Motivo: obrigatorio.

Regras:

- A data do ajuste deve respeitar o dia do primeiro apontamento.
- A hora pode estar no dia seguinte quando o turno virar a noite.
- Exemplo: entrada 22:00 no dia 23/04 e saida 03:00 no dia 24/04. O ajuste pertence ao dia 23/04.
- A solicitacao fica aguardando aprovacao do admin.

---

## 7. Ajuste de Localizacao

Use quando o ponto foi feito com localizacao pendente.

Campos:

- Motivo: obrigatorio.

Fluxo:

1. Usuario solicita ajuste.
2. Admin aprova ou recusa.
3. App recebe o status na sincronizacao.
4. Se aprovado, a localizacao pendente sai da tela.
5. Se recusado, a localizacao original permanece.

---

## 8. Recusados

![Tela Recusados](assets/manual-telas/Recusados.jpg)

Use esta tela para consultar apontamentos ou solicitacoes recusadas.

Passos:

1. Toque em Atualizar.
2. Aguarde o spinner finalizar.
3. Leia o alerta de conclusao.
4. Consulte os itens recusados e seus motivos.

---

## 9. Config

![Tela Config](assets/manual-telas/Config.jpg)

Use esta tela para configuracoes gerais.

O envio de relatorio por email fica em Meus Pontos, nao em Config.

O endereco da API e definido no arquivo `.env` usado para gerar o APK:

```text
EXPO_PUBLIC_BACKEND_URL=https://api.cipolatti.com.br:5000
```

---

## 10. Sincronizacao recomendada

Antes de iniciar o dia:

1. Sincronize Integrantes e Apontamentos.
2. Sincronize Clientes.

Durante o dia:

1. Registre pontos mesmo sem internet.
2. O app salva localmente.

Ao final do dia:

1. Sincronize Integrantes e Apontamentos.
2. Confira Meus Pontos.
3. Solicite ajustes pendentes.
4. Envie o relatorio por email quando necessario.

---

## 11. Prints ainda recomendados

Para completar uma versao mais detalhada, ainda vale incluir prints de:

- Captura de biometria.
- Detalhe do dia em Meus Pontos.
- Ajuste de batida.
- Ajuste de localizacao.
