#!/bin/bash
# Auto-recovery dashboard launcher
# Usage: ./scripts/start-dashboard.sh [port]

PORT=${1:-3001}
export PORT

echo "Starting Ralph Dashboard on port $PORT (auto-recovery enabled)"

while true; do
  # Clean stale cache
  rm -rf .next

  # Build and start in production mode
  npm run build 2>&1 | tail -5

  if [ $? -ne 0 ]; then
    echo "[$(date)] Build failed, retrying in 5s..."
    sleep 5
    continue
  fi

  echo "[$(date)] Server starting on port $PORT..."
  npm run start 2>&1

  EXIT_CODE=$?
  echo "[$(date)] Server exited with code $EXIT_CODE, restarting in 3s..."
  sleep 3
done
