# Dancing Hippo

What would a real hippo's skeleton have to do to dance the ballet in *Fantasia*?

A browser tool built around an anatomically grounded hippo skeleton. The current version shows the skeleton standing. Next: joint sliders, range-of-motion limits, and the arabesque.

## Run it
    npm install
    npm run dev

## What is real and what is modelled
| Source | Bones |
|---|---|
| Scans of one juvenile hippo (Lapworth Museum) | skull and jaw, atlas, axis, pelvis, sacrum, scapula, humerus, radius/ulna, femur, tibia/fibula |
| Scan of another hippo (University of Dundee) | front foot: 8 wrist bones, 4 metacarpals, 12 toe bones, 7 sesamoids, scaled to 80% to fit this forearm |
| Stand-ins | hind foot long bones, toes and sesamoids, adapted from the front foot scan because no hind foot scan was found |
| Modelled for this project | all other vertebrae, ribs, sternum and cartilage, kneecaps, hind ankles |

Scanned limbs are from the right side; the left side is mirrored. The viewer names the source of each bone and can tint everything that isn't a real scan. Modelled shapes are approximations and should not be used as anatomical references.

Vertebra counts (7 neck, 15 thoracic, 4 lumbar, 6 sacral) follow Flower, *An Introduction to the Osteology of the Mammalia* (1885). The tail count is an estimate. Proportions of the modelled bones were judged by eye from photographs of museum mounts and from the online [University of Liège skeleton](https://sketchfab.com/3d-models/hippopotamus-skeleton-050cdf0cac824fb38cfb49d9d29848a1) by jmch, used only as a visual reference; no data from that model is included.

The atlas and axis files were rescaled when they were exported. The build script corrects them to the size recorded in the original OBJ files.

## Rebuild the skeleton (needs Blender)
First download three scans from Sketchfab (free login) as GLB and save them in `data/raw/`:

- [forefoot](https://sketchfab.com/3d-models/hippopotamus-forefoot-8808ef8a6022451b9ac92a4b4f0a0f5f) as `forefoot.glb`
- [atlas](https://sketchfab.com/3d-models/hippopotamus-atlas-vertebra-0e847e4a54474a48a8060c5458b56c2a) as `atlas.glb`
- [axis](https://sketchfab.com/3d-models/hippopotamus-axis-vertebra-4ee54aa804ed4b189b51e3bc4327c003) as `axis.glb`

Then:

    sh tools/fetch_scans.sh
    npm run skeleton

## Credits and licences of the scans
**Front foot:** "[Hippopotamus- forefoot](https://sketchfab.com/3d-models/hippopotamus-forefoot-8808ef8a6022451b9ac92a4b4f0a0f5f)", *Hippopotamus amphibius* DUNUC 1991, scanned by Courtney Wong, courtesy of the D'Arcy Thompson Zoology Museum, University of Dundee Museum Collections. Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes: split into bones, simplified, scaled, re-posed and mirrored; also adapted into stand-in hind feet.

**All other scans:** Lapworth Museum of Geology, digitised by Jack Mayer Wood, licensed for non-commercial use with attribution (CC BY-NC). Changes: simplified, repositioned and mirrored; atlas and axis rescaled. Sources: [atlas](https://sketchfab.com/3d-models/hippopotamus-atlas-vertebra-0e847e4a54474a48a8060c5458b56c2a), [axis](https://sketchfab.com/3d-models/hippopotamus-axis-vertebra-4ee54aa804ed4b189b51e3bc4327c003), [femur](https://zenodo.org/records/10314283), [scapula](https://zenodo.org/records/10356498), [sacrum](https://zenodo.org/records/10310885), [pelvis](https://zenodo.org/records/10365907), [tibia and fibula](https://zenodo.org/records/10272647), [humerus](https://zenodo.org/records/10296822), [radius and ulna](https://zenodo.org/records/10235152), [skull](https://zenodo.org/records/10326706).

`public/models/hippo_skeleton.glb` contains all of these, so the non-commercial restriction applies to it as a whole.
