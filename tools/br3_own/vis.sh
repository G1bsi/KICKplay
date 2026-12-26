#!/bin/bash
# vis.sh <ім'я> — що видно з власних очей: стани зі списку й випадкові пози, жилети 0–3; пише v_<ім'я>_*.f32 (бере bake.py)
T="$(cd "$(dirname "$0")" && pwd)"; N=$1; S=stand,chute,walk,jog,sprint,back,left,right,crouch,crwalk,half,low,lean,ads,alt,jump,vault,climb,prone1
for v in 0 1 2 3; do b=$((v>0?v-1:0)); node "$T/soft.mjs" vA$v --mesh $N.bin --clay --vest $v --bag $b --w 800 --h 450 --rand 450 --seed 3$v --dens v_${N}_r$v.f32 > v_${N}_r$v.log 2>&1; node "$T/soft.mjs" vA$v --mesh $N.bin --clay --vest $v --bag $b --w 1600 --h 900 --set $S --cols 6 --dens v_${N}_s$v.f32 >> v_${N}_r$v.log 2>&1; done
