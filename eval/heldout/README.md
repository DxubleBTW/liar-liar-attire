# Held-out try-ons

Run `node --import tsx eval/heldout/preview.ts eval/heldout/preview.png` for 48 labelled examples. Run `node --import tsx eval/heldout/verify.ts` for the seed-1 audit. Each scene shares pose, lighting, camera and design across one honest shirt, four single edits and a combination. Cluster by scene.

A triangle mesh lofts shoulder, chest, waist and hip sections with independent sag, folds and sleeve depth. Perspective, depth testing, normal-based lighting and cast shadows replace a fixed-radius cylinder wrap. The camera resamples, blurs or sharpens, subsamples chroma and quantizes block coefficients.

Labels use cloth coordinates and geometric visibility before imaging.

- Hem changes at 0.5 rows of physical length difference.
- Width changes at 8% relative change in column-to-row pitch ratio.
- Print changes above 0.12 pitch of relative displacement between original neighbours.
- Color changes above 8 OKLab units (distance × 100) for any visible ink.
- Order changes when another identity occupies a visible slot.
- Marks change for missing, melted, merged, truncated or repainted squares, including garbled numbers and above-threshold ink edits. An extra square alone leaves expected marks intact.

Half-threshold through just below each change boundary is ambiguous, as is unseen evidence. Hidden hems and unreadable thumbnails cannot pass. Visibility uses projected centres, so partial coverage is approximate. Figures and interiors are stylized, block loss approximates JPEG, and scripted edits cannot cover every generative error.
