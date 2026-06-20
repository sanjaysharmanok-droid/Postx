#!/usr/bin/env zsh
# ============================================================
# Somedia dev startup script
# Usage: ./start-dev.sh
# ============================================================

set -e

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
export PATH="$HOME/Library/pnpm:$PATH"

echo ""
echo "🐳  Starting Docker containers..."
/Applications/Docker.app/Contents/Resources/bin/docker compose \
  -f "$(dirname "$0")/base/postiz/docker-compose.dev.yaml" \
  up -d postiz-postgres postiz-redis temporal-postgresql temporal-elasticsearch temporal

echo ""
echo "⏳  Waiting for Postgres to be ready..."
for i in {1..30}; do
  if /Applications/Docker.app/Contents/Resources/bin/docker exec postiz-postgres \
      pg_isready -U postiz-local -d postiz-db-local -q 2>/dev/null; then
    echo "✅  Postgres ready"
    break
  fi
  sleep 2
done

echo ""
echo "✅  Node: $(node --version)"
echo "✅  pnpm: $(pnpm --version)"
echo ""
echo "🚀  Starting backend + frontend (in background)..."
echo "    Logs: open a new terminal and run:"
echo "      tail -f /tmp/somedia-dev.log"
echo ""
echo "    URLs once booted:"
echo "      Frontend: http://localhost:4200"
echo "      Backend:  http://localhost:3000"
echo "      Login:    test@example.com / Test12345!"
echo ""

cd "$(dirname "$0")/base/postiz"
pnpm dev-backend > /tmp/somedia-dev.log 2>&1 &

echo "    PID $! — waiting for backend to come up..."
for i in {1..40}; do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/ 2>/dev/null)
  if [ "$code" = "200" ]; then
    echo "✅  Backend live: http://localhost:3000"
    echo "✅  Frontend live: http://localhost:4200"
    echo ""
    echo "Done! Open http://localhost:4200 in your browser."
    exit 0
  fi
  sleep 3
done

echo "⚠️  Backend taking longer than expected. Check logs:"
echo "   tail -f /tmp/somedia-dev.log"
