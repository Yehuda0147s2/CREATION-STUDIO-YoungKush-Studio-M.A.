#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

echo "Installing CREATION STUDIO Termux packages (Low-Resource Profile)..."
pkg update -y
pkg install -y ffmpeg python espeak-ng git nodejs-lts

export CREATION_STUDIO_OFFLINE="false"
python "$(dirname "$0")/check_environment.py"
echo "Note: Desktop CUDA/NVENC packages are skipped on Android Termux; CPU low-resource mode active."
