# Final blind pictures

Run `npx tsx eval/final/preview.ts sheet.png` for 12 shirts and 12 shop examples. The preview supplies its own plain, striped and badged drawings.

Each seeded scene pairs an honest image with five edits. An inverse displacement field fits the drawing to a posed mannequin. Folds, cast shadows, light falloff, grain, focus and a Sharp JPEG round trip affect every version alike. A shop scene also shares a fitted grey tee photo and an honest blocks reference.

Labels follow the edits. Each rendered pixel records its source coordinates unless cropped or hidden by the arm. The generator counts visible samples and checks decoded pixel differences against the honest image in the affected regions. Small shifts or weak evidence are ambiguous. Occluded regions and detail below the focus limit are unseen. An edit with no confirmed change gets an ambiguous case label.

These are stylized frontal views. Visibility thresholds approximate human judgment. Pattern selection assumes a dominant flat fabric color and enough repeat contrast. The author did not see the detector, other generators, tests or scoring code.
