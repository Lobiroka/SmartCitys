# ETL em uma instancia Lightsail

## Estado e capacidade

Configuracao preparada; **nao implantada nem homologada no servidor**. O Compose
pode executar em instancia exclusiva, opcao recomendada, ou em host compartilhado
com capacidade verificada. A API e o APK precisam da integracao publicada para
consumir a camada; versionar o Compose nao inicia servicos.

A instancia informada tem **2 GiB RAM, 2 vCPUs e 60 GB SSD** e ja executa
Keycloak. Nao iniciar esta stack nela no tamanho atual. Os limites iniciais da
ETL somam **2304 MiB** (Prefect 768 + runner 1536), antes do sistema operacional,
Keycloak, banco do Keycloak e outros processos. `lightsail.sh` exige **3072 MiB
de MemAvailable** antes de iniciar servidor, carga ou agendamento. Isso e uma
margem inicial conservadora, nao uma garantia de capacidade permanente.

Dimensionar o plano depois de medir o Keycloak; nao decidir apenas pelo total
nominal de RAM. Limites de CPU/memoria podem fazer uma carga falhar dentro do
container; nao aumente limites sem reavaliar o host. Nao usar swap como forma de
encaixar esta stack nos 2 GiB. Preparar a imagem em outra maquina ou na CI, pois
os limites de runtime nao limitam o consumo do build.

## Arquitetura

- Projeto Compose exclusivo `smartcitys-etl`, com rede e volumes proprios.
- Apenas `prefect-server` e `etl-runner`; Spark executa dentro do runner, em
  `local[1]`. Nao precisa de cluster/master/worker Spark separado neste recorte.
- MongoDB externo guarda bronze; Neon externo recebe as tres tabelas prata.
- Keycloak, seu banco, proxy, portas, DNS e certificados continuam no projeto
  existente. Nao juntar arquivos com `-f compose-do-keycloak.yml`.
- Metrics continua na API atual e recebe **outra conexao**, somente SELECT, em
  `DATABASE_URL_ETL`. O runner recebe a conexao escritora `DATABASE_URL`.
- UI/API Prefect somente em **127.0.0.1:14200**, para acesso por tunel SSH.
  Sem Keycloak/OIDC no Prefect; nao publicar a porta ou criar DNS publico.

O Compose reutiliza o Dockerfile Python 3.12/Java 17. Containers usam UID 10001,
raiz somente leitura, diretorios temporarios limitados, logs com rotacao,
reinicio automatico e limites aplicaveis ao Docker Compose fora de Swarm.
Metadados Prefect usam SQLite em volume proprio, para **um servidor e um runner**.
Nao escalar replicas nesta configuracao.

## 1. Conferir o servidor e preparar os acessos

No Linux, conferir sem alterar os servicos existentes:

```bash
free -m
df -h /
docker stats --no-stream
docker compose version
ss -lnt | grep ':14200' || true
```

Requer Docker Engine Linux e Compose v2 com `up --wait` e `--pull never`.
Resolver conflito de porta antes de iniciar. Verificar espaco para imagem,
arquivos temporarios e metadados, alem do espaco usado pelo Keycloak.

O responsavel cadastra acesso Mongo restrito ao banco bronze e permite o IP de
saida do Lightsail na lista de rede do provedor. Nao abrir para todos os IPs.
No Neon, separar escritor ETL e leitor Metrics, ambos com TLS; conferir chaves,
colunas e backup antes de adaptar tabelas existentes. Sao as tabelas:
`recife_populacao_saneamento`, `recife_bairros_limites`, `recife_inundacao_sgb`.
Este Compose nao provisiona usuarios, permissoes, regras de rede ou bancos.

## 2. Construir e transportar a imagem

Usar o mesmo commit revisado no build e no servidor. Em outra maquina com Docker
Linux (incluindo Docker Desktop), na pasta `pipelines/recife`:

```bash
docker build --platform linux/amd64 -t smartcitys-recife-etl:lightsail .
docker image save -o smartcitys-recife-etl.tar smartcitys-recife-etl:lightsail
```

O exemplo atende host x86_64; conferir `uname -m` no Lightsail antes. Para host
ARM64, construir para `linux/arm64` e validar as dependencias nessa arquitetura.
Transferir a imagem pelo acesso SSH ja autorizado e executar no servidor:

```bash
docker image load -i /caminho/da/imagem/smartcitys-recife-etl.tar
```

Registrar commit e ID da imagem para repeticao/retorno. A imagem contem codigo,
nao conexoes privadas: o `.dockerignore` ja exclui os arquivos de ambiente.
Nao commitar arquivos `.tar` de imagem.

## 3. Configurar o arquivo privado

No checkout do commit revisado, a partir da raiz do repositorio:

```bash
install -d -m 700 "$HOME/.config/smartcitys"
# Executar a copia somente na primeira configuracao, sem sobrescrever credenciais.
test -e "$HOME/.config/smartcitys/etl-lightsail.env" || \
  install -m 600 pipelines/recife/sample.lightsail.env \
    "$HOME/.config/smartcitys/etl-lightsail.env"
```

Editar o arquivo no proprio servidor. Preencher apenas `MONGODB_URI` e
`DATABASE_URL` com acessos exclusivos e autorizados; nunca colar valores no chat,
README ou logs. URLs devem codificar caracteres especiais da senha. Nao copiar
ambiente do Keycloak, RDS, Firebase ou Expo. O servidor Prefect nao recebe o
arquivo de conexoes: somente o runner o recebe.

```bash
export ETL_ENV_FILE="$HOME/.config/smartcitys/etl-lightsail.env"
cd pipelines/recife
sh lightsail.sh check
```

O `check` valida memoria, Docker e Compose sem iniciar servicos nem imprimir a
configuracao expandida. Na instancia atual de 2 GiB, a recusa por memoria e o
resultado esperado. Nao executar o Compose diretamente para contornar a checagem.

## 4. Primeira carga, antes do agendamento

Depois de dimensionar o host, carregar a imagem e revisar os acessos:

```bash
sh lightsail.sh load
sh lightsail.sh status
```

O helper inicia apenas Prefect, espera sua saude e executa `python run_etl.py`
em container temporario com os mesmos limites. Recusa a carga manual enquanto
o runner agendado estiver rodando. Nao executar duas cargas manuais em paralelo.
O encerramento `Completed` do flow deve ser conferido; container vivo/health
verde nao comprova uma carga completa. Validar fontes, anos, contagens,
geometrias, repeticao sem duplicatas e acesso SELECT no Neon. Os ensaios da PR
obtiveram 94 bairros e 422 areas; sao referencia historica, nao contagens fixas.

Acompanhar `docker stats --no-stream`, memoria livre e o login em uma conta
pessoal do Keycloak durante a carga. Falha por memoria, login lento ou falta de
folga impede homologar a coabitacao; aumentar capacidade ou separar o runner.
Nao rodar testes destrutivos contra Mongo/Neon compartilhados ou RDS.

## 5. API, painel e agendamento

Na infraestrutura da **API**, publicar Metrics da PR #48, configurar
`DATABASE_URL_ETL` com leitor Neon e recriar somente Metrics usando o Compose
atual da API. Nao usar este Compose para subir Metrics ou Gateway no Lightsail.
Validar `/metrics/dashboard`, `/metrics/inundation` e
`/metrics/indicators/neighborhoods` com token/papel apropriado; `/health` sozinho
nao verifica dados ETL. Depois validar mapa, Dashboard e jornada do app e gerar
o APK correspondente. Nenhuma chave Google/Firebase nova e necessaria apenas
para mover a ETL.

Para consultar Prefect, abrir um tunel no seu computador, usando a configuracao
SSH ja autorizada (substituir o alias pelo seu host):

```bash
ssh -N -L 14200:127.0.0.1:14200 alias-lightsail
```

Abrir `http://127.0.0.1:14200`. A UI usa a API nesse mesmo endereco; manter o
tunel aberto. Nao abrir 14200, 4200 ou portas Spark no firewall publico.

Depois da primeira carga e da leitura pelo app aprovadas:

```bash
sh lightsail.sh schedule
sh lightsail.sh status
sh lightsail.sh logs
```

Cron padrao: **03h, America/Recife**, uma execucao agendada por vez. `schedule`
registra a agenda; nao dispara necessariamente uma carga imediata. O horario
so executa com servidor e runner disponiveis. A reinicializacao automatica nao
e garantia de reprocessar todos os horarios perdidos. Conferir a primeira
execucao automatica e os estados Failed/Crashed no Prefect. Logs podem conter
detalhes de conexao/erros: revisar antes de compartilhar.

## Parada, atualizacao e recuperacao

```bash
sh lightsail.sh stop
```

Para somente esta stack, pausando a agenda no encerramento normal. Preserva
volumes, Mongo, Neon e Keycloak. A API continua consultando a ultima carga
publicada. Indicadores/limites e SGB tem transacoes separadas: uma falha SGB nao
desfaz indicadores que ja foram publicados.

Antes de atualizar imagem, registrar commit/ID anterior, garantir que nao ha
carga manual ativa, parar esta stack e salvar os volumes Prefect/runner com ela
parada. Fazer backup dos bancos pelos provedores antes de mudancas de esquema.
Transportar/carregar a nova imagem e repetir `check`, `load` e `schedule`.
Reverter a imagem nao reverte os dados publicados ou o esquema no Neon: isso
exige restauracao controlada do backup correspondente.

Nao usar `down -v`, `docker system prune` ou comandos no projeto do Keycloak
para operar esta integracao. Parar a ETL nao libera a necessidade de manter
backups do Keycloak independentes.

## Verificacoes realizadas nesta preparacao — 30/11/2026

- Sintaxe do helper aprovada com `bash -n`.
- `docker compose config --quiet` aprovado com Compose 2.39.4, sem daemon,
  usando somente `sample.lightsail.env`, com valores ficticios.
- Modelo resolvido conferido: dois servicos, memoria limitada, porta apenas
  loopback e conexoes Mongo/Neon somente no runner.
- Memoria de 2 GiB simulada: inicio recusado antes de chamar Docker. Memoria
  suficiente e Docker simulados: `check` termina sem iniciar containers.
- `git diff --check` aprovado.

O [ensaio local separado](BENCHMARK.md#validacao-local--30112026) depois validou
build Linux e duas cargas reais em bancos descartaveis, com pouca folga de
memoria. A execucao deste Compose de implantacao, persistencia/retomada apos
reboot e convivencia com Keycloak ainda exigem validacao no servidor
dimensionado. As verificacoes locais nao homologam o Lightsail.
