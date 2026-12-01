#!/usr/bin/env bash
# PlayNexStore — wipe + install limpio de Dokploy (correr como root en el VPS)
# Uso: bash dokploy-fresh-install.sh
# ⚠️ Borra el panel Dokploy actual y SUS volúmenes (apps desplegadas vía Dokploy se pierden del panel).
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Debe correr como root"
  exit 1
fi

echo "==> Removiendo servicios Dokploy..."
docker service remove dokploy dokploy-traefik dokploy-postgres 2>/dev/null || true
docker service remove dokploy-redis 2>/dev/null || true
docker container remove -f dokploy-traefik 2>/dev/null || true

echo "==> Removiendo volúmenes..."
docker volume remove -f dokploy dokploy-postgres dokploy-redis 2>/dev/null || true

echo "==> Removiendo redes..."
docker network remove -f dokploy-network 2>/dev/null || true

echo "==> Saliendo de swarm..."
docker swarm leave --force 2>/dev/null || true

echo "==> Limpiando /etc/dokploy..."
rm -rf /etc/dokploy

echo "==> Instalando Dokploy fresco..."
curl -sSL https://dokploy.com/install.sh | sh

IP="$(curl -sS -m 5 ifconfig.me || hostname -I | awk '{print $1}')"
echo
echo "=============================================="
echo "Dokploy instalado."
echo "Abrí YA el panel (antes que otro lo tome):"
echo "  http://${IP}:3000"
echo "Creá el admin (email + password fuertes)."
echo "Luego: Settings → Profile → API/CLI Keys → crear key."
echo "Pegá en .env.local del repo:"
echo "  DOKPLOY_URL=http://${IP}:3000"
echo "  DOKPLOY_API_KEY=<la-key>"
echo "=============================================="
