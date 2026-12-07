#!/usr/bin/env bash
set -euo pipefail

echo "Installing CREATION STUDIO prerequisites for Debian/Ubuntu/Kali Linux..."
sudo apt-get update
sudo apt-get install -y ffmpeg python3 python3-venv espeak-ng tesseract-ocr git

echo "Checking Node.js..."
if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js >= 20 LTS to run the web workstation."
fi

python3 "$(dirname "$0")/check_environment.py"
