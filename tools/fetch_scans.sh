#!/bin/sh
# Download the Lapworth Museum scans from Zenodo (about 350 MB) and simplify all scans into data/low.
# forefoot.glb, atlas.glb and axis.glb need a Sketchfab login: see README.md.
set -e
cd "$(dirname "$0")/.."; mkdir -p data/raw data/low
while read -r name record file; do
  [ -s "data/raw/$name.glb" ] || curl -fL "https://zenodo.org/records/$record/files/$file.glb?download=1" -o "data/raw/$name.glb"
  blender -b --factory-startup -P tools/prepare_scan.py -- "data/raw/$name.glb" "data/low/$name.glb" > /dev/null
  echo "ready: $name"
done <<LIST
femur 10314283 25e8fa09667b4d5c895b9d993b76ce69
scapula 10356498 5085758b4e6f422d81bfc217404d8867
sacrum 10310885 2b47b8f1fae243b795bfe1869e251df8
pelvis 10365907 d10a88f04042430f97d5f102a318a2c8
tibfib 10272647 cbe71f9f44f04816a4e51dd6c9539a54
humerus 10296822 4e3a2b4ec27e40ff912d1cd21f321af9
radulna 10235152 22fc3b4f06314db3b462d96b99183143
skull 10326706 2e90e06b3d5547e0aec53bf600012a26
LIST
for name in atlas axis; do
  [ -s "data/raw/$name.glb" ] || { echo "missing data/raw/$name.glb (see README.md)"; exit 1; }
  blender -b --factory-startup -P tools/prepare_scan.py -- "data/raw/$name.glb" "data/low/$name.glb" > /dev/null
  echo "ready: $name"
done
[ -s data/raw/forefoot.glb ] || { echo "missing data/raw/forefoot.glb (see README.md)"; exit 1; }
blender -b --factory-startup -P tools/prepare_foot.py -- data/raw/forefoot.glb data/low/forefoot.glb > /dev/null
echo "ready: forefoot"
