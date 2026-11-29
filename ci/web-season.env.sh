# Only Vercel's production web build enables the reviewed pro surfaces
# (dYdX TP/SL, Futures History, Spot Depth, Spot Trade).
# Preview/development/local builds fail closed. android:sync does not source
# this file and explicitly sets all flags false before building.
if [ "${VERCEL_ENV:-}" = "production" ]; then
  export VITE_ENABLE_DYDX_TPSL=true
  export VITE_ENABLE_FUTURES_HISTORY=true
  export VITE_ENABLE_SPOT_DEPTH=true
  export VITE_ENABLE_SPOT_TRADE=true
else
  export VITE_ENABLE_DYDX_TPSL=false
  export VITE_ENABLE_FUTURES_HISTORY=false
  export VITE_ENABLE_SPOT_DEPTH=false
  export VITE_ENABLE_SPOT_TRADE=false
fi
