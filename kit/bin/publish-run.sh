#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# claude-workflow-kit script
# Setzt den Veroeffentlichungslauf fort: node .claude/kit/night.mjs --publish-run --resume
# Der Eintrag aus board.mjs publish-run install bzw. pacer install ruft es alle 10 Minuten (Issue #2711).
# KIT_NODE nennt den absoluten Pfad von node, KIT_PATH den PATH des Projekts beim Anlegen: launchd
# und cron starten ohne den PATH der Sitzung, der Lauf startet aber Sitzungen und git.
set -euo pipefail
cd "$(dirname "$0")"
if [ -n "${KIT_PATH:-}" ]; then export PATH="$KIT_PATH"; fi
exec "${KIT_NODE:-node}" .claude/kit/night.mjs --publish-run --resume "$@"
