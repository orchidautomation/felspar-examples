#!/usr/bin/env bash
# The Python example (agent.yaml quality.ci python-example): install its pinned package in its own venv, as someone
# copying it would, then byte-compile it and import what it uses. Needs Python 3.11 or later; runs no decision.
set -euo pipefail
cd "$(dirname "$0")/../no-agent-python"
python3 -m venv .venv
.venv/bin/pip install --quiet -r requirements.txt
.venv/bin/python -m py_compile decide.py
.venv/bin/python -c "from felspar import Client; from felspar.generated.api.agents import decide_job, describe_job; from felspar.generated.models.decision_input_facts import DecisionInputFacts"
echo "no-agent-python installs, compiles and imports"
