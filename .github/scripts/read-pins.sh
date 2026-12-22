#!/usr/bin/env bash
set -euo pipefail

jq -er '"client=" + (.config.client_revision | select(test("^[0-9a-f]{40}$")))' package.json
jq -er '"node=" + (.config.node_version | select(test("^[0-9]+([.][0-9]+){2}$")))' package.json
