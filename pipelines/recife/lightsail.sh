#!/bin/sh
# Operacao exclusiva de smartcitys-etl. Nao administra o Keycloak.
set -eu

task=${1:-check}
case "$task" in
  check|start|load|schedule|status|logs|stop) ;;
  *) echo 'Uso: sh lightsail.sh check|start|load|schedule|status|logs|stop' >&2; exit 2 ;;
esac

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
: "${ETL_ENV_FILE:?Defina ETL_ENV_FILE com o caminho absoluto do arquivo privado da ETL}"
case "$ETL_ENV_FILE" in
  /*) ;;
  *) echo 'ETL_ENV_FILE deve ser um caminho absoluto no Linux.' >&2; exit 1 ;;
esac
if [ ! -r "$ETL_ENV_FILE" ]; then
  echo 'Arquivo privado da ETL inexistente ou sem permissao de leitura.' >&2
  exit 1
fi
export ETL_ENV_FILE

compose() {
  docker compose --env-file /dev/null --project-name smartcitys-etl \
    --file "$script_dir/compose.lightsail.yml" "$@"
}

preflight() {
  if [ "$(uname -s)" != Linux ]; then
    echo 'A verificacao de capacidade deve executar no host Linux do Lightsail.' >&2
    exit 1
  fi
  available_kib=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
  case "$available_kib" in
    ''|*[!0-9]*) echo 'Nao foi possivel medir MemAvailable.' >&2; exit 1 ;;
  esac
  # Limites dos containers: 2304 MiB, mais 768 MiB de folga no host.
  # Nao reduzir para acomodar uma instancia de 2 GiB com Keycloak.
  if [ "$available_kib" -lt 3145728 ]; then
    echo 'ETL nao iniciada: sao necessarios 3072 MiB livres (MemAvailable).' >&2
    echo 'Aumente o plano ou execute a ETL em outro host. Preserve a memoria do Keycloak.' >&2
    exit 1
  fi
  echo 'Memoria disponivel atende a margem inicial; acompanhar consumo durante a carga.'
}

case "$task" in
  check|start|load|schedule) preflight ;;
esac
docker compose version >/dev/null
if [ "$(docker info --format '{{.OSType}}')" != linux ]; then
  echo 'Este Compose exige Docker Engine com containers Linux.' >&2
  exit 1
fi
# --quiet valida sem expandir senhas na saida.
compose config --quiet

start_server() {
  compose up -d --no-build --pull never --wait prefect-server
}

case "$task" in
  check) echo 'Configuracao valida. Nenhum container foi iniciado.' ;;
  start) start_server ;;
  load)
    if [ -n "$(compose ps --status running --quiet etl-runner)" ]; then
      echo 'Pare o runner agendado antes da carga manual: sh lightsail.sh stop.' >&2
      exit 1
    fi
    start_server
    compose run --rm --no-deps etl-runner python run_etl.py
    ;;
  schedule)
    start_server
    compose up -d --no-build --pull never --no-deps etl-runner
    ;;
  status) compose ps ;;
  logs) compose logs --tail 100 prefect-server etl-runner ;;
  stop)
    compose stop etl-runner
    compose stop prefect-server
    ;;
esac
