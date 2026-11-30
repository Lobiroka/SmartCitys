"""Mesmo modo serve da implantacao, sem cron: o ensaio dispara duas execucoes."""
from orchestrate_prefect import etl_recife_flow


if __name__ == "__main__":
    etl_recife_flow.serve(
        name="recife-benchmark",
        limit=1,
        global_limit=1,
        pause_on_shutdown=True,
        tags=["benchmark"],
    )
