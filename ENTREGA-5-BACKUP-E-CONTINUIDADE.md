# Entrega 5 — Plano de backup, recuperação e continuidade

Versão 1.0 — 01/12/2026. Responsável inicial: Robson (`@DarkArtsBM`).

## 1. Escopo e estado

Plano baseado na arquitetura da `main`, incluindo a integração ETL da PR #48,
incorporada no commit `a68db16`. A operação documentada utiliza EC2 para Gateway,
Demand e Metrics, RDS para ocorrências e identidades, e Keycloak no Lightsail.
As fotos são persistidas como texto/base64 no PostgreSQL. S3 para fotos continua
como evolução separada.

A main também contém a ETL Recife, MongoDB bronze, Spark, PostgreSQL/Neon prata e
Prefect. A publicação e a homologação dessa integração na nuvem precisam ser
confirmadas no inventário. A configuração de Lightsail da ETL exige capacidade
própria, conforme seu guia. A existência do código não comprova implantação.

**Estado do plano:** política proposta. Retenções, jobs de backup, permissões,
cópias independentes e metas de recuperação dependem de ativação e ensaios.
Nenhuma configuração de nuvem ou restauração foi executada para elaborar este documento.

Referências internas: [README](README.md), [ambiente da equipe](docs/team-development.md),
[distribuição Android](apps/mobile/RELEASE-PREVIEW.md),
[ETL](pipelines/recife/README.md) e [operação Lightsail da ETL](pipelines/recife/LIGHTSAIL.md).

## 2. Objetivos de recuperação

RPO é a perda máxima aceitável de dados recentes. RTO é o prazo desejado para
restabelecer o componente após a declaração do incidente. São metas iniciais,
a confirmar com tempos medidos em restaurações.

| Componente | RPO proposto | RTO proposto |
| --- | --- | --- |
| Ocorrências, fotos, históricos e inscrições de push | Até 1 hora | Até 8 horas |
| Identidades e papéis do Keycloak | Até 1 hora | Até 8 horas |
| Configuração operacional e credenciais | Última alteração aprovada | Até 8 horas |
| Código e migrations integrados | Último commit integrado | Até 4 horas |
| APK, assinatura e distribuição | Última versão homologada | Até 1 dia útil |
| Cache e métricas recalculáveis | Reconstrução a partir do banco | Até 2 horas após recuperar o banco |
| Bronze, prata e metadados da ETL, quando ativados | Até 24 horas | Até 1 dia útil |

A meta de uma hora para bancos depende da recuperação pontual do RDS e da
verificação do último instante recuperável. O dump diário complementar oferece
um ponto de recuperação de até 24 horas, se as demais cópias estiverem indisponíveis.

## 3. Inventário e responsabilidades

Robson coordena backup, recuperação, validação e liberação do ambiente. Definir
um substituto nominal, com conta individual, MFA e acesso de recuperação testado.
O implementador do componente participa da validação funcional.

Manter um inventário privado atualizado após cada alteração operacional:

- Instâncias, região, bancos, schemas, endpoints e versões dos serviços.
- Local dos backups, retenção efetiva e último backup/restauração verificados.
- Configuração Compose da AWS, Caddy/proxy, rede, DNS e certificados.
- Local autorizado dos secrets e das chaves de criptografia, com responsáveis.
- Commit e digest das imagens implantadas, migrations aplicadas e APK homologado.
- Uso de Redis/Valkey para cache, Pub/Sub ou filas e procedimento de reprocessamento.
- Provedores e plano efetivo de MongoDB/Neon, quando ativados, e armazenamento do Prefect.

O inventário compartilhável contém referências e responsáveis. Senhas, tokens,
keystore e chaves privadas ficam em armazenamento protegido.

## 4. Política de backup e retenção

| Recurso | Procedimento proposto | Frequência e retenção |
| --- | --- | --- |
| Instância RDS | Backup automático com recuperação pontual e alerta para atraso do instante recuperável | Retenção de 14 dias, verificada diariamente |
| Bancos `smartcity` e `keycloak` | Dumps lógicos consistentes e criptografados, com roles/permissões necessárias documentadas | Diário, com 14 diários, 8 semanais e 6 mensais |
| RDS antes de mudança relevante | Snapshot identificado pelo commit e operação, antes de migration ou atualização | Por alteração, por pelo menos 30 dias e até validar a mudança |
| EC2 e Lightsail do Keycloak | Snapshot do servidor/volume e cópia da configuração operacional | Semanal e antes de mudanças, mantendo 4 semanais e 2 pré-mudança |
| Configuração e secrets | Histórico protegido de valores e referências após alteração, incluindo proxy, DNS e assinatura | Após cada alteração, preservando versões necessárias à recuperação |
| Código e migrations | Espelho Git em destino independente, com branches/tags e objetos Git LFS necessários aos binários | Diário, 30 cópias diárias e versões homologadas |
| APK e imagens Docker | Arquivo da versão homologada com commit, versão, digest/SHA-256 e data | Últimas 3 versões e entregas acadêmicas |
| Evidências da CI | Copiar relatórios, logs relevantes e conclusão da entrega para armazenamento independente | Cada entrega, durante o projeto e por 6 meses após sua conclusão |
| MongoDB bronze, quando ativado | Backup consistente dos snapshots e metadados, nativo do provedor quando disponível ou exportação validada | Diário, 14 diários e 8 semanais |
| PostgreSQL/Neon prata, quando ativado | Backup do provedor conforme plano contratado e dump lógico das três tabelas publicadas | Diário e antes de mudar o ETL, 14 diários e 8 semanais |
| Prefect, quando ativado | Backup consistente dos metadados e da configuração do deployment/agenda | Diário e após mudanças, 14 diários e 4 semanais |

Usar ferramentas de dump compatíveis com a versão do PostgreSQL. Dumps devem
concluir com código de saída de sucesso e ser testados por restauração. Um arquivo
existente ou uma lista de tabelas no dump não comprova recuperabilidade.

Snapshots de máquinas complementam a recuperação das configurações. Bancos e
arquivos ativos exigem mecanismo consistente próprio. No Prefect com SQLite,
utilizar backup consistente do SQLite ou parar o servidor de forma controlada
antes da cópia. Preservar apenas uma cópia do arquivo SQLite durante escrita
pode perder transações associadas ao journal/WAL.

## 5. Armazenamento e proteção

Manter dados operacionais, backups do provedor e uma cópia independente
criptografada. Propor um bucket privado dedicado a backups com versionamento,
retenção e permissões restritas, separado dos servidores e das futuras fotos.
Para incidentes que afetem a conta principal, planejar uma cópia em conta ou
destino independente e testar o acesso pelo substituto.

Registrar SHA-256, tamanho, data UTC, origem, versão do banco e resultado de cada
backup. Preservar os manifestos junto às cópias. As chaves de descriptografia e
os meios de recuperação das contas precisam estar disponíveis mesmo após a
perda do servidor ou computador principal.

Backups contêm dados pessoais e credenciais. Restringir acesso, registrar
consultas e aplicar descarte ao vencer a retenção. Excluir recursos temporários
somente após preservar evidências e obter autorização específica.

## 6. Cuidados por componente

### Ocorrências e fotos

Copiar o banco completo, incluindo imagens/base64, históricos, inscrições de
push e `_prisma_migrations`. No ensaio, abrir fotos de teste e conferir os vínculos
e status, além das contagens. Se o armazenamento migrar para S3, revisar o plano
para recuperar objetos e referências no banco em conjunto.

### Keycloak

Preservar banco, versão exata, configuração, temas, extensões e referências aos
secrets. Os identificadores dos usuários devem corresponder aos `keycloak_sub`
das ocorrências. Se os dois bancos compartilharem uma instância RDS, preferir
restauração para o mesmo instante. Se recuperar apenas um deles, verificar os
vínculos antes de liberar acesso.

Exportação de realm é complementar. Possui limitações de cobertura e consistência,
e o procedimento oficial exige parada dos nós para consistência do export.
O export parcial do console não é suficiente para recuperar identidades.

### Redis/Valkey

Reconstruir métricas e cache a partir do PostgreSQL. Antes de recriar ou restaurar
o estado, identificar mensagens pendentes e definir reprocessamento com controle
de duplicação. Eventos Pub/Sub não persistidos podem ter sido perdidos e exigem
reconciliação a partir do banco e dos registros disponíveis. Confirmar se filas
duráveis exigem política adicional de backup e persistência.

### Distribuição Android

Preservar keystore e sua senha em armazenamento protegido, projeto Expo, pacote,
runtime, canais e versões OTA. Registrar certificados autorizados no Maps e as
referências à configuração Firebase. Validar instalação/atualização com a mesma
assinatura e compatibilidade do runtime antes de distribuir uma recuperação.

### ETL

Preservar bronze permite reprocessar o snapshot original, mesmo que a API pública
mude ou fique indisponível. Recuperar bronze e prata com fonte, ano e data de
extração, vinculados ao commit da pipeline. Validar também geometrias e classes.
A carga atual não deve substituir silenciosamente um conjunto histórico perdido.

Manter o runner/agendamento pausado durante a recuperação. Restaurar os metadados
Prefect, conferir tarefas e agenda e só depois reativar. A configuração proposta
usa um servidor e um runner, com concorrência 1. O Metrics recebe conexão SELECT
separada da conexão escritora usada pelo ETL.

## 7. Procedimento de recuperação

1. Declarar o incidente e registrar início, sintomas, alcance e responsável.
2. Conter a causa. Suspender escritas quando houver risco de corrupção e preservar logs.
3. Identificar o último estado íntegro e escolher o ponto de recuperação, com perda estimada.
4. Preparar ambiente isolado e restrito, com push, agendas e outras ações externas bloqueados.
5. Restaurar o RDS para uma nova instância ou recuperar o dump em banco novo. Conferir rede, parâmetros, permissões e criptografia.
6. Recuperar Keycloak com versão compatível, preservando usuários e seus identificadores.
7. Recriar Gateway, Demand e Metrics com imagens/configurações compatíveis com o schema restaurado. Conferir migrations aplicadas antes de executar qualquer nova migration.
8. Recuperar conexões e secrets na origem autorizada, validar HTTPS, issuer, audience e controles de acesso.
9. Reconstruir cache e reconciliar eventos pendentes. Recuperar a ETL separadamente, mantendo a API principal operacional quando a camada analítica estiver indisponível.
10. Executar os critérios de aceite abaixo e registrar dados recuperados e lacunas.
11. Com aprovação do responsável, trocar endpoints/DNS necessários e liberar o tráfego. Essas alterações exigem autorização específica.
12. Acompanhar erros e integridade. Registrar RPO/RTO efetivos, causa e ações corretivas.

Se a validação falhar, manter a recuperação isolada e preservar o ambiente anterior
para diagnóstico. Uma falha de deploy pode permitir voltar à imagem anterior,
desde que o schema seja compatível. Migration destrutiva exige plano de dados
próprio e avaliação das escritas ocorridas após a mudança.

## 8. Critérios de aceite da restauração

- `/health` e dependências essenciais disponíveis.
- Login de cidadão e gestor, emissão/validação de tokens e permissões preservadas.
- Consulta de ocorrências antigas com fotos, históricos e vínculos `keycloak_sub` íntegros.
- Criação, edição e exclusão autorizadas de ocorrência fictícia no ambiente isolado.
- Alteração de status pelo gestor e bloqueio de acesso de outro cidadão.
- Consulta de métricas, reconstrução do cache e reconciliação dos eventos.
- Logout e restauração de sessão no APK homologado.
- Quando ativada, leitura das três tabelas ETL, indicadores e polígonos com fonte/ano corretos.
- Push real validado apenas após autorização, usando conta/aparelho de teste e evitando reenvio de eventos antigos.

## 9. Monitoramento, ensaios e evidências

**Diariamente:** verificar conclusão dos backups, idade das cópias, integridade dos
manifestos e último instante recuperável do RDS. Alertar Robson e o substituto
quando uma rotina falhar ou o RPO estiver ameaçado. Investigar e registrar a
correção antes de considerar a proteção restabelecida.

**Mensalmente:** restaurar os bancos em ambiente isolado, testar a descriptografia
e executar o aceite funcional. Incluir bronze/prata/Prefect quando ativados.

**A cada entrega:** arquivar APK, objetos LFS, imagens, configuração e migrations,
conferindo a correspondência com o commit homologado.

**Trimestralmente:** ensaiar reconstrução completa de um servidor e medir o RTO.

Cada ensaio deve conter data UTC, responsável, identificadores dos backups,
commit/digests, início/fim, ponto recuperado, perda observada, testes, contagens,
fotos verificadas, falhas e aceite. Revisar capturas para remover dados pessoais
e secrets antes de compartilhar. Recursos temporários são removidos após aceite
e autorização, preservando as evidências.

## 10. Ativação pendente

- [ ] Confirmar inventário real de RDS, Keycloak, EC2, Redis/Valkey e implantação ETL.
- [ ] Aprovar RPO/RTO e indicar substituto nominal.
- [ ] Auditar retenção, janela e último instante recuperável do RDS.
- [ ] Configurar dumps, snapshots, armazenamento independente e alertas.
- [ ] Conferir permissões, MFA e recuperação das chaves/assinatura.
- [ ] Arquivar versões homologadas e objetos Git LFS correspondentes.
- [ ] Executar a primeira restauração isolada e registrar evidências.
- [ ] Ajustar as metas aos tempos medidos e revisar o plano após mudanças de arquitetura.

## Referências técnicas

- [Restauração de snapshot no RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_RestoreFromSnapshot.html).
- [Recuperação pontual no RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html).
- [Importação/exportação do Keycloak e suas limitações](https://www.keycloak.org/server/importExport).

As capacidades de backup dos serviços MongoDB/Neon e suas retenções dependem do
plano contratado. Confirmá-las no inventário antes de declarar essas metas atendidas.
