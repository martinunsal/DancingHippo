# Dancing Hippo

What would a real hippo's skeleton have to do to dance the ballet in *Fantasia*?

![The skeleton inside a see-through hippo body, mid-hop in the ballonné pose, beside the matching film frame](docs/screenshot.png)

A browser tool built around an anatomically grounded hippo skeleton. Every joint has sliders, and each slider shows where the bones themselves would stop it. It comes with thirteen poses: eight read from frames of the film and five from ballet class.

## Dedication
For Rebecca, Christmas 2026.

## Author
Designed, coded and sculpted by Claude Opus 5.6 (Anthropic), working in Claude Code. Art direction by Martin Ünsal.

## Run it
**[Open Dancing Hippo in your browser](https://martinunsal.github.io/DancingHippo/)**

To keep a copy that works offline, right-click [the single-file version](https://martinunsal.github.io/DancingHippo/dancing-hippo.html), choose Save Link As (Download Linked File in Safari), and double-click the saved file on a computer. To build that file yourself:

    npm install
    npm run single     # writes dist-single/dancing-hippo.html

To work on the code:

    npm run dev

## Sliders
- **Blue:** the bones allow it.
- **Red:** bones collide, or the joint comes apart.

Both are computed from the bone shapes in the background and updated as you pose, because one joint's limits depend on the others. Muscles, ligaments and skin are not modelled and would stop a real hippo sooner, so blue means "not ruled out by the bones", not "comfortable".

How it is worked out: collisions are tested on simplified copies of the bones, shrunk by 2 mm. A joint counts as apart when less than 40% of the socket surface that touches the other bone in the standing pose is still within 14 mm of it. This applies to the head, shoulders, elbows, hips and knees. The 2 mm, 40% and 14 mm are judgement calls. Limits that involve modelled bones are rough guides. Contacts between neighbouring ribs, and between ribs and the spine or breastbone, are ignored.

The pose is stored in the page address, so a copied link reopens it. Click a bone to find its sliders.

    npm test    # checks the joints and their limits

## Poses
**From *Fantasia*:** penché, ballonné, tour en l'air, pas de chat, élancé, retiré, à la barre and terre à terre. The names are ballet terms picked to suit each frame, not names used by the film.

**From ballet class:** arabesque, plié, en pointe, pirouette and grand jeté.

Each comes in two versions:

- **Balletic** gets as close to the ballet position as it can, even where bones collide.
- **Plausible** is the closest match found with no bones colliding and no joint coming apart, then tipped until it balances. It is still not something a living hippo could do.

The *Fantasia* poses are matched to angles read by eye from single frames, so depth is a guess, and her partners are left out. That matters for balance: in penché, retiré and à la barre someone is holding her up. The arabesque is matched in the same way to one drawing. The others aim at the textbook position for a human dancer. `npm run fit <pose> [seed]` runs the random search and prints both versions; the chosen ones are in `src/poses.json`, and a closer match may exist. The search discourages twisting the spine and sliding the shoulder blades, because no bone stops either one, so the shoulder blades can still float off the ribs.

Choosing a *Fantasia* pose shows its frame beside the hippo. These are eight reduced-size stills from *Fantasia* (1940), © Disney, in `public/frames/`. They are included for comparison and commentary in a non-commercial, educational project, are not covered by any licence given here, and imply no endorsement by Disney.

## Imbalance-o-meter
Shows how far the hippo's weight lies outside its feet. `npm run balance` tips and rolls each plausible pose until the weight is over the feet, bending the standing ankle where that keeps the sole flat. The balletic poses make no attempt to balance. The weight comes from the body below, taking flesh as equally heavy throughout, so lungs and dense bone are ignored.

## The body
The skin is grown afresh for each pose (`src/body.ts`), because stretching one skin over these poses tore it at the armpits and groin. Each part (trunk, head, legs, tail) is a set of rounded shapes fixed to the bones. A part joins its neighbour softly only around its own joint. Anywhere else two parts meet, they press together and leave a crease, so an arm resting on the belly still looks like an arm. The face and feet are grown at a finer grain than the rest. The skeleton moves at once, and the skin appears when it is finished.

Skin folds, toes, nails, eyes, colour and wrinkles are shaped by eye from photographs of living hippos, around a juvenile's bones. She is meant to be a slightly storybook hippo, not an anatomical reference. The body does not limit the pose: only bones count for the red zones, so flesh may pass through flesh.

Two optional effects, under **Skin effects** in the panel, are off by default so that they don't distract from how the body follows the skeleton: **Bulge where pressed** swells the flesh beside a crease, and **Rolls where she bends** gathers the skin on the inside of a bend in the trunk. Both are drawn for looks and do not simulate real flesh.

## To do
- An opening jaw. The skull and jaw are one piece at the moment.
- Jiggle, and moving between poses on a timeline.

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

`public/models/hippo_skeleton.glb` and `public/models/hippo_collision.glb` contain all of these, so the non-commercial restriction applies to both files as a whole.
