#!/usr/bin/env bash
set -euo pipefail

# One-click LAN Dev Server + Desktop/Mobile Test Runner for qi-hustle-3d
# Usage:
#   ./tools/dev_lan.sh                 # Start LAN dev server (port 5173) + show Desktop & Mobile URLs
#   ./tools/dev_lan.sh --test          # Run build + Playwright desktop/mobile tests, then start LAN dev server
#   ./tools/dev_lan.sh --test-only     # Run build + Playwright desktop/mobile tests only
#   ./tools/dev_lan.sh --check         # Print detected Desktop/Mobile URLs & WSL2 portproxy status without starting server
#   ./tools/dev_lan.sh --port 5174     # Use a custom port (default: 5173)

PORT=5173
RUN_TESTS=0
TEST_ONLY=0
CHECK_ONLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --test)
      RUN_TESTS=1
      shift
      ;;
    --test-only)
      RUN_TESTS=1
      TEST_ONLY=1
      shift
      ;;
    --check)
      CHECK_ONLY=1
      shift
      ;;
    --port)
      PORT="${2:-5173}"
      shift 2
      ;;
    -h|--help)
      sed -n '4,10p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "$REPO_ROOT"

# Detect WSL2 environment and LAN IP
IS_WSL=0
if grep -qi microsoft /proc/version 2>/dev/null; then
  IS_WSL=1
fi

WSL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
LAN_IP=""
PORTPROXY_OK=0

detect_windows_lan_ip() {
  local raw
  raw="$(ipconfig.exe < /dev/null 2>/dev/null | iconv -f cp950 -t utf-8 2>/dev/null || ipconfig.exe < /dev/null 2>/dev/null || true)"
  # Pick the first IPv4 address from a section that has a non-empty IPv4 default gateway (e.g. 192.168.x.x / 10.x.x.x)
  echo "$raw" | awk '
    /IPv4/ {
      if (match($0, /[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/)) {
        ip = substr($0, RSTART, RLENGTH)
      }
    }
    /(預設閘道|Default Gateway)/ {
      in_gw = 1
    }
    in_gw && /[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/ {
      if (ip != "" && ip !~ /^172\.(1[6-9]|2[0-9]|3[0-1])\./) {
        print ip
        exit
      }
      in_gw = 0
    }
    /^[[:space:]]*$/ {
      in_gw = 0
    }
  '
}

check_wsl_portproxy() {
  local out
  out="$(netsh.exe interface portproxy show v4tov4 < /dev/null 2>/dev/null | iconv -f cp950 -t utf-8 2>/dev/null || netsh.exe interface portproxy show v4tov4 < /dev/null 2>/dev/null || true)"
  if echo "$out" | awk -v p="$PORT" -v wip="$WSL_IP" '$1 == "0.0.0.0" && $2 == p && $3 == wip && $4 == p { found=1 } END { exit !found }'; then
    PORTPROXY_OK=1
  else
    PORTPROXY_OK=0
  fi
}

if [[ "$IS_WSL" -eq 1 ]]; then
  LAN_IP="$(detect_windows_lan_ip)"
  check_wsl_portproxy
else
  LAN_IP="$WSL_IP"
fi

if [[ "$RUN_TESTS" -eq 1 ]]; then
  echo "============================================================"
  echo "🧪 Step 1/3: TypeScript 檢查與建置 (npm run build)"
  echo "============================================================"
  npm run build

  echo ""
  echo "============================================================"
  echo "🧪 Step 2/4: 營業執照牌組單元與場景測試"
  echo "============================================================"
  npx tsx tools/test_licenses.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 3/5: 冰塊倒數與擴散 v2 單元與整合測試"
  echo "============================================================"
  npx tsx tools/test_ice.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 4/6: bounty 槽小託付與交單預覽單元測試"
  echo "============================================================"
  npx tsx tools/test_bounty_errands.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 5/7: 難度分檔與月制賽季框架單元測試"
  echo "============================================================"
  npx tsx tools/test_season_brackets.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 6/7: 營業執照 Phase 2（新執照／解鎖／法寶軸）測試"
  echo "============================================================"
  npx tsx tools/test_license_phase2.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 6/9: 扭蛋造型收集與紙娃娃衣櫃單元測試"
  echo "============================================================"
  npx tsx tools/test_gacha.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 7/10: 競速對戰（Race Versus）單元與 10,000 場模擬測試"
  echo "============================================================"
  npx tsx tools/test_race.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 8/11: 排行榜（分檔分榜＋月結算）單元與整合測試"
  echo "============================================================"
  npx tsx tools/test_leaderboard.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 9/12: 週末特別玩法與活動復刻單元測試"
  echo "============================================================"
  npx tsx tools/test_weekend.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 10/12: 月制劇情章節資料驗證與觸發引擎測試"
  echo "============================================================"
  npx tsx tools/test_narrative.ts

  echo ""
  echo "============================================================"
  echo "🧪 Step 11/12: Playwright 桌面與手機端視覺／功能測試"
  echo "============================================================"
  npx tsx tools/verify_3d_visual.ts
  echo "✅ 所有自動化測試皆通過！"
  echo ""

  if [[ "$TEST_ONLY" -eq 1 ]]; then
    exit 0
  fi
fi

echo "============================================================"
echo "🍵 qi-hustle-3d 開發伺服器連線資訊"
echo "============================================================"
echo "  🖥️  Desktop Local : http://localhost:${PORT}/"
if [[ -n "$LAN_IP" ]]; then
  echo "  📱 Mobile LAN    : http://${LAN_IP}:${PORT}/"
  echo "  🔧 Mobile Debug  : http://${LAN_IP}:${PORT}/?debug=1&jump=day_1"
else
  echo "  📱 Mobile LAN    : (無法自動偵測區網 IP，請執行 ipconfig 查詢)"
fi

if [[ "$IS_WSL" -eq 1 ]]; then
  if [[ "$PORTPROXY_OK" -eq 1 ]]; then
    echo "  ✅ WSL2 portproxy : 已就緒 (0.0.0.0:${PORT} -> ${WSL_IP}:${PORT})"
  else
    echo "  ⚠️  WSL2 portproxy : 尚未對應到目前的 WSL IP (${WSL_IP}:${PORT})"
    echo "     若手機無法連線，請在「系統管理員 PowerShell」執行以下一行指令："
    echo ""
    echo "     netsh interface portproxy delete v4tov4 listenport=${PORT} listenaddress=0.0.0.0; netsh interface portproxy add v4tov4 listenport=${PORT} listenaddress=0.0.0.0 connectport=${PORT} connectaddress=${WSL_IP}; New-NetFirewallRule -DisplayName \"WSL Vite ${PORT}\" -Direction Inbound -Protocol TCP -LocalPort ${PORT} -Action Allow -ErrorAction SilentlyContinue"
  fi
fi
echo "============================================================"

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  exit 0
fi

# Check if port is already in use
if ss -tln 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${PORT}$"; then
  echo "ℹ️  Port ${PORT} 目前已有服務正在執行中，可直接用上方網址開啟！"
  echo "   若需改用其他 port，請執行：./tools/dev_lan.sh --port 5174"
  exit 0
fi

echo "🚀 啟動 Vite LAN 開發伺服器 (0.0.0.0:${PORT})..."
exec npx vite --host 0.0.0.0 --port "${PORT}" --strictPort
