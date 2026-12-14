#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# claude-workflow-kit script
# Startet einen Durchgang des Taktgebers: node .claude/kit/night.mjs --pacer
# KIT_NODE nennt den absoluten Pfad von node, KIT_PATH den PATH der Sitzung beim Anlegen; beide setzt
# der Eintrag aus pacer install, weil launchd und cron ohne den PATH der Sitzung starten (Issue #2443).
# Der Durchgang startet Sitzungen mit claude, dazu git und die Pruefer (Issue #2972).
set -euo pipefail
cd "$(dirname "$0")"
if [ -n "${KIT_PATH:-}" ]; then export PATH="$KIT_PATH"; fi
exec "${KIT_NODE:-node}" .claude/kit/night.mjs --pacer "$@"
