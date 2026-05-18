# Checklist de Segredos e Configuracoes Sensiveis do exPonto

## Objetivo

Mapear configuracoes sensiveis que nao devem ficar expostas em repositorio versionado nem em ambientes sem protecao adequada.

## 1. Itens encontrados no projeto atual

### Arquivo

[appsettings.json](C:/Users/wesley/Documents/Playground/exPonto/api/appsettings.json)

### Pontos de atencao

- `ConnectionStrings:Postgres` no arquivo versionado ja foi neutralizada para placeholder
- `Jwt:Secret` no arquivo versionado permanece como placeholder e a API falha fora de desenvolvimento se continuar inseguro
- `LocationAdjustment:AdminEmail` no arquivo versionado ja foi limpo
- segredos reais antigos ainda devem ser considerados potencialmente expostos se ja foram usados/publicados

## 2. Recomendacao de tratamento

- manter `appsettings.json` apenas com valores neutros ou placeholders;
- usar `appsettings.Local.json` fora do Git para desenvolvimento local;
- usar variaveis de ambiente em homologacao e producao;
- rotacionar imediatamente segredos ja expostos;
- revisar historico do GitHub se segredo sensivel ja foi publicado.

## 3. Itens que devem sair de arquivo versionado

- senha do PostgreSQL
- segredo JWT
- credenciais SMTP
- eventuais chaves futuras de push, storage, analytics ou terceiros

## 4. Padrao recomendado

### Desenvolvimento local

- `appsettings.json` limpo
- `appsettings.Local.json` ignorado no Git

### Homologacao / Producao

- variaveis de ambiente
- cofre de segredos, se disponivel

## 5. Acoes imediatas

1. Rotacionar senha do banco se ela ja foi compartilhada ou publicada
2. Gerar novo `Jwt:Secret` forte para producao
3. Validar se o repositorio remoto guarda historico com os segredos antigos
4. Confirmar que producao usa variaveis de ambiente ou arquivo local fora do Git
5. Criar checklist operacional de publicacao

## 6. Situacao atual

- `api/appsettings.json` ja foi saneado
- `api/appsettings.Local.json` ficou reservado para desenvolvimento local e fora do Git
- a API passou a falhar fora de desenvolvimento se usar connection string default ou `Jwt:Secret` fraco
