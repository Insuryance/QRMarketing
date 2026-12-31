# Changes

Every change to how codes are drawn is listed here with its reason and its measured effect. A change stays only if it raises the score and the logo still looks right. Ideas that failed are listed too, so nobody has to try them twice.

## How changes are measured

- **The test:** `test/phone_bench.py` takes 18 simulated photographs of each finished logo: near and far, tilted, out of focus, in poor light. The score counts four strict scanners (`@paulmillr/qr`, OpenCV's two detectors, BoofCV), because codes that only passed forgiving scanners failed on a real phone.
- **Three sets of logos:** 15 for tuning, 12 for checking that a gain was not luck, and 12 more that were first opened after changes 1 to 3 were finished.
- **A fifth scanner,** quirc, took no part in any decision. It only checked finished results.
- **Limits:** these are simulations. A difference of two or three points on one logo is noise. None of this replaces scanning the saved file with a real phone.

## 2026-12-31: easier to scan, Full logo look

| Strict scanner reads | Before | After |
|---|---|---|
| Tuning logos (15) | 92.5% | **96.9%** |
| Check logos (12) | 82.9% | **94.9%** |
| Fresh logos (12), changes 1 to 3 only | 93.3% | **94.8%** |
| Fresh logos (12), all four changes | 93.3% | **97.0%** |
| Weakest single logo in the two unseen sets | 23 of 72 | **60 of 72** |
| quirc, check logos | 83.8% | **94.9%** |
| quirc, fresh logos | 93.1% | 94.0% |

The fairest number is the third row: those logos played no part in changes 1 to 3. Change 4 was prompted by a weak logo in that set.

### 1. Slightly bigger squares

- **What:** a full look starts at QR version 5 (37 squares across), not 6 (41).
- **Why:** each square is about 10% wider, so it survives distance and blur better. Version 4 scored higher still (96.9% against 95.9% on the tuning logos, each with change 2), but logos visibly broke up, so 5 is the floor.
- **Effect:** tuning 92.5% to 95.8%, check 82.9% to 83.1%.
- **Learned from:** [qart-php](https://github.com/mikaelcarlavan/qart-php), whose author reports that dense codes fail in the field at small sizes even when software reads them.

### 2. Fuller squares over the artwork

- **What:** squares drawn on top of the logo fill 90% of their cell. They used to shrink to between 70% and 90%.
- **Why:** a scanner samples a cell and compares it with its surroundings. A small square on busy artwork blends into it once blurred.
- **Effect:** with change 1, tuning 95.8% to 95.9%, check 83.1% to 85.3%. On its own, tuning 92.5% to 94.4%.
- **Learned from:** qart-php (marks need their full area of ink) and [HTQRCodeGen](https://github.com/Goldenkiuren/HTQRCodeGen), which scores marks by how well they survive blur.

### 3. Stronger error correction, only where a logo needs it

- **What:** after drawing at level M, eight tougher simulated photographs are taken. If any reader misses one, the same logo is tried at level Q, and Q is kept only if it reads more of them.
- **Why:** Q repairs about 25% damage against 15%, but leaves less spare room to follow the artwork. Using Q everywhere scored 96.9% and 92.6%, but the share of artwork kept fell from 91% to 80%, and letters inside logos became hard to read. Choosing per logo keeps 88%.
- **Effect:** tuning 95.9% to 96.9%, check 85.3% to 92.1%. The weakest case, a red letter on black, went from 26 to 69 of 72.
- **Learned from:** qart-php (flat logos want more error correction) and [halftone-qrcode](https://github.com/IguanaBob/halftone-qrcode), which measures how much repair capacity a finished code uses up.

### 4. A tile for solid logos that leave the code too small

- **What:** when the code would span less than 52% of a solid logo, the logo now goes on a tile by default. `--tile none`, or "Logo as it is" in the app, keeps the old way.
- **Why:** wide shapes and overlapping circles have plenty of colour but only a small square to put a code in.
- **Effect:** the three logos it applies to went from 53 to 72, 44 to 64 and 67 to 71. Check set 92.1% to 94.9%, fresh set 94.8% to 97.0%. Roomier shapes got worse on a tile (a shield fell from 72 to 64), so they are left alone. The 52% line rests on few logos and may move.
- **Learned from:** looking at our own weakest results.

### Also changed

- `test/phone_bench.py` has six harder photographs, 18 in place of 12. Nearly everything passed the old ones, so they could not show whether a change helped. Scores from before this date are out of 48, not 72.
- The Walmart example uses `--level Q`. At the new defaults it dropped from 69 to 63 of 72; with Q it reads 70.

### Inside the logo: no change

Nothing tried today beat the current version, so its images are identical to before.

## Tried and dropped

Scores are for the tuning logos. The starting point was 92.5% for full and 73.0% for inside.

| Idea | Where it came from | Result |
|---|---|---|
| Full: level L, to follow the logo more closely | [qart.js](https://github.com/kciter/qart.js) and other QArt tools | 83.5%, much worse |
| Full: clear border two cells wide | The usual advice for more quiet space | 91.1%. The code has to shrink to make room |
| Full: darker ink | More contrast | 92.3% |
| Full: tile with tighter corners | Room for a bigger code | 90.7% |
| Full: only the logo's exact colours, no soft tints | More contrast | 92.8%, then 96.6% against 96.9% with the changes above. No clear gain |
| Full: square centre in the alignment mark | [quirc](https://github.com/dlbeer/quirc) scores that mark's fit | 92.6%, within noise |
| Inside: no missing cells at all | qart-php (keep a zero error budget) | 72.6%. Forces smaller codes |
| Inside: wider gap between code and texture | Quiet zone advice | 72.9% |
| Inside: lighter texture | Less clutter round the code | 73.4%, within noise |
| Inside: darker ink | More contrast | 72.8% |
| Inside: positions ranked by weights learned from 159 measured codes | Our own data | Better on paper, worse in use: 69.1%, and 77.9% against 80.8% on the check logos |
| Inside: refuse positions where a marker overhangs the ink | A shield whose sliced markers never scanned | 71.1%. The live photographs already avoid that spot, and the rule threw out good ones |
| Inside: tougher photographs when choosing a position | Worked for the full look | 70.4% |

## Projects studied

No code was copied. [qart-php](https://github.com/mikaelcarlavan/qart-php), [HTQRCodeGen](https://github.com/Goldenkiuren/HTQRCodeGen), [halftone-qrcode](https://github.com/IguanaBob/halftone-qrcode), [qart.js](https://github.com/kciter/qart.js), [ZXing](https://github.com/zxing/zxing), [quirc](https://github.com/dlbeer/quirc) and [QR-Code-generator](https://github.com/nayuki/QR-Code-generator). quirc also confirms an older rule here: it measures the grid from the timing lines, which is why those must never be broken.
