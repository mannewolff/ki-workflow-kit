#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# claude-workflow-kit script
# Startet einen Durchgang des Taktgebers: node .claude/kit/night.mjs --pacer
# KIT_NODE nennt den absoluten Pfad von node; den setzt der Eintrag aus pacer install, weil launchd
# und cron ohne den PATH der Sitzung starten (Issue #2443).
set -euo pipefail
cd "$(dirname "$0")"
exec "${KIT_NODE:-node}" .claude/kit/night.mjs --pacer "$@"
