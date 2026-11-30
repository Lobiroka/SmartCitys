# Medir a ETL antes de contratar Lightsail de 2 GB

Este ensaio local executa **duas cargas completas reais** IBGE/Prefeitura/SGB →
MongoDB local → Spark → PostgreSQL local. O runner continua em modo Prefect
`serve`, como na implantacao: a execucao filha e o processo que aguarda trabalho
compartilham o mesmo limite. O controlador dispara os flows via API local, sem
um segundo CLI Prefect dentro do orcamento medido. Nao ha cron automatico no
ensaio; nao depende de aguardar 03h. Nao usa fixtures para simular consumo.

## Pre-requisitos

- Node.js 22+ e Docker Desktop com containers Linux (ou Docker Engine + Compose
  v2 no Linux), iniciado. Sem Docker, o comando recusa e nao gera aprovacao.
- Pelo menos **4 GiB disponiveis para a VM/Engine Docker local**, mais espaco
  para baixar imagens/construir Spark. Este requisito e da maquina de ensaio,
  nao do servidor proposto: os bancos descartaveis simulam servicos externos e
  consomem recursos adicionais fora do orcamento medido.
- Internet para baixar imagens/dependencias e consultar as tres fontes publicas.
- Executar no computador de desenvolvimento; nao no host atual do Keycloak,
  Docker remoto, RDS, Mongo ou Neon compartilhados.

## Como executar no PowerShell

Na raiz desta branch:

```powershell
npm.cmd run etl:benchmark -- --check
npm.cmd run etl:benchmark
```

O primeiro comando verifica Docker Linux, capacidade e configuracao, sem iniciar
containers. O segundo constroi a imagem (etapa fora da medicao), cria um projeto
novo `smartcitys-etl-bench-<identificador aleatorio>`, inicia bancos e Prefect,
executa duas cargas e coleta as amostras. Cada carga tem prazo de 20 minutos;
estouro de prazo ou indisponibilidade de fonte publica e inconclusivo, nao prova
falta de memoria. A construcao inicial pode demorar ate 30 minutos.

Nao precisa configurar `.env`, tokens ou conexoes cloud. O Compose tem URLs
fixas dos bancos locais e usa arquivo de ambiente vazio; ignora o `.env` normal.
Mongo/PostgreSQL nao publicam portas. Prefect expoe uma porta aleatoria somente
em 127.0.0.1, usada pelo controlador. Apenas consultas a fontes publicas saem
para a internet; os acessos de persistencia permanecem na rede do ensaio.

## Orcamento e coleta

| Componente medido | RAM maxima | CPU maxima |
|---|---:|---:|
| Prefect server | 512 MiB | 0,5 vCPU |
| Runner, processo serve e Spark | 1024 MiB | 1,5 vCPU |
| **Total maximo dos dois** | **1536 MiB** | **2 vCPUs** |

`memswap_limit` e igual ao limite de memoria: o ensaio nao disfarca falta de RAM
usando swap adicional. Sobram 512 MiB **nominais** em uma maquina de 2048 MiB;
o Lightsail pode reportar menos memoria utilizavel, como os 1905 MiB da captura.
Isso precisa ser medido no servidor, junto do consumo real de Linux/Docker.

O controlador amostra `docker stats`, guarda CPU e RAM em CSV e calcula os picos
observados individuais e a maior soma de uma rodada de amostras. Ao fim da carga,
le tambem o pico do cgroup quando acessivel e os eventos `oom_kill` do cgroup v2,
que permitem identificar um processo Java morto mesmo com o runner ainda vivo.
O pico do cgroup pode incluir cache que o Docker desconta na exibicao. CPU/disco
e creditos de burst do Lightsail nao sao reproduzidos. A soma por amostragem pode
perder picos breves; `OOMKilled`, estados dos flows e logs entram na avaliacao.
Nao reinicia containers automaticamente para mascarar falhas.

A validacao exige as tres tabelas prata nao vazias, limites para os bairros,
percentuais de saneamento na faixa valida, snapshots nas cinco colecoes bronze
e as duas execucoes `COMPLETED`. Registra contagens das duas cargas; se a fonte
nao gerar novos snapshots, as contagens prata tambem devem permanecer estaveis.
As chaves das tabelas e IDs dos snapshots impedem duplicatas por reexecucao.

## Resultados e interpretacao

Arquivos em `test-results/etl-benchmark/<execucao>/` (ignorados pelo Git):

- `report.json`: limites, duracoes, contagens, estados/OOM e conclusao.
- `memory.csv`: amostras de RAM e CPU por componente e etapa.
- `run-1.log`, `run-2.log`, `prefect.log`: diagnostico disponivel das cargas.

| Resultado | Interpretacao |
|---|---|
| `insufficient-for-this-configuration` | OOM ou erro de memoria; esta distribuicao de 2 GB nao passou. |
| `completed-with-little-headroom` | Completou, mas atingiu pelo menos 85% de um limite ou do orcamento; nao recomendar compra com essa folga. |
| `candidate-requires-lightsail-validation` | Duas cargas validas, amostradas e com folga observada; candidato a confirmar no Lightsail. |
| `inconclusive` | Fonte, dados, Docker, runner ou coleta falharam; investigar antes de decidir RAM. |

Aprovacao local **nao altera** o Compose de implantacao nem seu bloqueio de
3 GiB livres. Se os resultados sustentarem 2 GB, revisar os limites de
implantacao separadamente e homologar uma carga na instancia exclusiva.
Nao extrapolar um resultado para a maquina de 2 GB que ja hospeda Keycloak.

No encerramento normal ou Ctrl+C, o controlador tenta remover **somente o projeto
aleatorio e seus volumes criados pelo ensaio**, preservando os relatorios.
Se houver falha de limpeza, `cleanupError` e o nome do projeto ficam no JSON;
revisar esse nome antes de limpar os recursos. Nao usar prune global. Uma queda
abrupta do computador pode deixar recursos para limpeza posterior.

## Validacao local — 30/11/2026

Depois de instalar Docker Desktop, o primeiro ensaio parou antes de qualquer
carga: o entrypoint tinha CRLF e o Linux retornou `exec ... failed: No such file
or directory` (exit 127). Atributos Git agora preservam LF nos scripts da
pipeline; o Dockerfile tambem normaliza o entrypoint durante o build. O coletor
inspeciona containers parados mesmo quando a falha ocorre antes da amostragem.

O ensaio seguinte, `2026-11-30T12-00-58-608Z-4158441a`, concluiu **duas cargas**:

| Medida | Resultado |
|---|---:|
| Duracao da carga 1 / 2 | 31,535 s / 36,2 s |
| Bairros / limites / areas SGB, nas duas cargas | 94 / 94 / 422 |
| Snapshots bronze por colecao, apos repetir | 1 |
| Pico individual Prefect (cgroup, inclui cache) | 411,98 MiB |
| Pico individual runner (cgroup, inclui cache) | 1024,09 MiB |
| Maior soma amostrada no Docker | 1236,6 MiB |
| Eventos `oom_kill` / erros de memoria | 0 / 0 |

Resultado: **`completed-with-little-headroom`**. O runner encostou no limite de
1024 MiB; os picos individuais nao sao necessariamente simultaneos e nao devem
ser somados como se fossem. A leitura do cgroup pode transitoriamente superar o
limite e inclui cache recuperavel. Este resultado mostra que duas cargas
couberam no orcamento controlado, mas nao homologa um Lightsail de 2 GB nem o
host compartilhado com Keycloak. Recomendacao continua sendo 4 GB para obter
folga, sujeita a verificacao no servidor.

Relatorio, CSV e logs locais estao em
`test-results/etl-benchmark/2026-11-30T12-00-58-608Z-4158441a/`; nao estao
versionados. Os bancos e containers descartaveis sao removidos no fim.

Sintaxe e testes do calculo/classificacao podem ser repetidos sem Docker:

```powershell
node --check scripts/etl-benchmark.mjs
node --test scripts/etl-benchmark-metrics.test.mjs
```

Para outro computador/commit, repetir o ensaio. O resultado observado aqui nao
substitui uma nova medicao nem os testes de API/app na infraestrutura final.
