# Politica de Privacidade do exPonto - Rascunho

> Documento inicial para validacao juridica. Nao substituir revisao formal por advogado ou encarregado.

## 1. Quem somos

O exPonto e uma plataforma de controle de ponto para equipes externas, com operacao em dispositivos moveis, sincronizacao com API e funcionalidades de validacao por biometria facial, geolocalizacao e controle por dispositivo autorizado.

## 2. Quais dados tratamos

Podemos tratar, conforme o perfil e a finalidade:

- nome e e-mail do usuario;
- credenciais de acesso e dados de sessao;
- identificador do dispositivo;
- nome, CPF e funcao de integrantes;
- template biometrico e, em compatibilidade legada, biometria facial recebida apenas para derivacao do template;
- geolocalizacao relacionada ao apontamento;
- dados de jornada, horarios, cliente, funcao, valor e status;
- solicitacoes de ajuste de localizacao e de batida;
- dados necessarios para envio de notificacoes por e-mail.

## 3. Finalidades do tratamento

Os dados sao tratados para:

- autenticar usuarios;
- controlar o dispositivo autorizado;
- cadastrar e gerenciar integrantes;
- validar apontamentos com biometria facial;
- validar a proximidade do cliente por geolocalizacao;
- registrar, sincronizar e auditar apontamentos;
- processar ajustes de localizacao e de batida;
- enviar e-mails operacionais e de recuperacao de senha;
- prevenir fraudes e garantir rastreabilidade operacional.

## 4. Dados pessoais sensiveis

O exPonto trata dados pessoais sensiveis, especialmente dados biometricos vinculados aos integrantes. Esses dados recebem tratamento reforcado e devem ser usados apenas nas finalidades estritamente necessarias ao funcionamento do sistema.

## 5. Compartilhamento de dados

Os dados podem ser compartilhados:

- entre aplicativo e API para sincronizacao;
- com provedores de infraestrutura necessarios ao funcionamento do sistema;
- com provedores de e-mail para envio de notificacoes;
- com administradores autorizados do sistema, quando necessario para analise e aprovacao de ajustes.

Nao realizamos compartilhamento para finalidades estranhas ao controle operacional do sistema.

## 6. Armazenamento local e operacao offline

Para permitir o uso offline, parte dos dados pode ficar armazenada no dispositivo do usuario, inclusive cadastro de integrantes, templates biometricos, apontamentos e ajustes pendentes. Esse armazenamento local existe para garantir continuidade operacional em campo.

## 7. Retencao e descarte

Os dados devem ser mantidos apenas pelo tempo necessario para cumprir sua finalidade, atender obrigacoes legais e suportar auditoria operacional. Os prazos especificos de retencao devem ser definidos em politica interna da organizacao.

Medidas tecnicas atualmente implementadas no sistema:

- limpeza automatica de sessoes expiradas antigas;
- limpeza automatica de codigos de recuperacao antigos;
- limpeza automatica de dispositivos bloqueados antigos sem sessao ativa;
- limpeza automatica de solicitacoes antigas ja decididas;
- purga local de historico e pendencias sincronizadas no aplicativo.

## 8. Direitos do titular

Nos termos da LGPD, o titular pode solicitar:

- confirmacao da existencia de tratamento;
- acesso aos dados;
- correcao de dados incompletos, inexatos ou desatualizados;
- informacao sobre compartilhamento;
- revisao das informacoes tratadas, quando aplicavel;
- eliminacao, bloqueio ou anonimizacao, quando cabivel e sem prejuizo de obrigacoes legais.

## 9. Seguranca

Adotamos medidas tecnicas e administrativas para proteger os dados pessoais, incluindo autenticacao, controle de sessao, controle de dispositivo, banco offline criptografado no aplicativo, protecao de informacoes sensiveis e reducao progressiva do armazenamento de biometria crua. Medidas adicionais podem ser implementadas de forma progressiva, conforme a evolucao do sistema e a avaliacao de riscos.

## 10. Incidentes de seguranca

Caso seja identificado incidente que possa acarretar risco ou dano relevante aos titulares, a organizacao devera avaliar o caso e adotar as providencias cabiveis, inclusive comunicacao aos titulares e a ANPD, quando aplicavel.

## 11. Contato

O controlador deve divulgar publicamente um canal de contato para assuntos de privacidade e protecao de dados, incluindo o contato do encarregado, quando aplicavel.

## 12. Observacoes para versao final

Antes de publicar a versao definitiva, este documento ainda precisa receber:

- nome da empresa/controlador;
- base legal por operacao de tratamento;
- prazos de retencao;
- contato do encarregado;
- lista final de operadores relevantes;
- versao final validada juridicamente.
