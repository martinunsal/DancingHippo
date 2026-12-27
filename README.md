# Dancing Hippo

What would a real hippo's skeleton have to do to dance the ballet in *Fantasia*?

A browser tool built around an anatomically grounded hippo skeleton. The current version shows the skeleton standing. Next: joint sliders, range-of-motion limits, and the arabesque.

## Run it
    npm install
    npm run dev

## What is real and what is modelled
| Source | Bones |
|---|---|
| Scans of one juvenile hippo | skull and jaw, pelvis, sacrum, scapula, humerus, radius/ulna, femur, tibia/fibula (right limbs; left limbs are mirrored) |
| Modelled for this project | all other vertebrae, ribs, sternum and cartilage, kneecaps, feet |

The viewer can tint the modelled bones. Their shapes are approximations and should not be used as anatomical references. Vertebra counts (7 neck, 15 thoracic, 4 lumbar, 6 sacral) follow Flower, *An Introduction to the Osteology of the Mammalia* (1885). The tail count and all modelled proportions are estimates checked by eye against photographs of museum mounts.

## Rebuild the skeleton (needs Blender)
    sh tools/fetch_scans.sh
    npm run skeleton

## Credits and licence of the scans
Hippopotamus bones from the Lapworth Museum of Geology, digitised by Jack Mayer Wood, licensed for non-commercial use with attribution (CC BY-NC). Simplified, repositioned and mirrored here. `public/models/hippo_skeleton.glb` contains them, so it carries the same non-commercial restriction.
Records: [femur](https://zenodo.org/records/10314283), [scapula](https://zenodo.org/records/10356498), [sacrum](https://zenodo.org/records/10310885), [pelvis](https://zenodo.org/records/10365907), [tibia and fibula](https://zenodo.org/records/10272647), [humerus](https://zenodo.org/records/10296822), [radius and ulna](https://zenodo.org/records/10235152), [skull](https://zenodo.org/records/10326706).
