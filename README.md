# QRMarketing

Turn a logo into a QR code. The logo stays whole, the code takes the logo's outline, and scanning the logo opens your link.

![Sample logos, each one a working QR code](samples/overview.png)

The usual "logo QR" is a square code with a small logo pasted over the middle. Here the logo *is* the code. A solid logo (circle, shield, heart) is filled by it. Lettering and open symbols carry it **inside their own strokes**, with nothing around them.

## Run it

It is a static site with no server and no account. Logos never leave the browser.

```sh
npm install      # only needed for the command line and tests
npm start        # then open http://localhost:8080
```

From the command line:

```sh
node bin/qrlogo.mjs logo.png yourcompany.com/offer -o out.png
node bin/qrlogo.mjs logo.png yourcompany.com/offer -o out.svg --shape circle --detail 8
```

| Option | Values | Default |
|---|---|---|
| `--shape` | `auto`, `inside` (in the ink), `outline` (fill the shape), `circle`, `square` | `auto` |
| `--part` | `1`, `2`, ... puts one code in that letter or tile, in reading order | off |
| `--spread` | `auto` (one sure code) or `whole` (every part) | `auto` |
| `--paper` | Adds a white background with a margin | off |
| `--detail` | QR version, 4 to 20. Higher means finer dots | `6` |
| `--level` | Error correction `L`, `M`, `Q`, `H`. Higher survives more damage, but follows the logo less | `M` |
| `--strength` | 0 (clearest logo) to 1 (easiest scan) | chosen by scan checks |
| `--size` | Longer side in pixels (PNG) | `1600` |

## How a camera reads a QR code

This project follows from one idea: **work out what a camera needs, protect exactly that, and spend everything else on the logo.** So here is the theory first.

### What is in the picture

| Part | What it does | Can the logo touch it? |
|---|---|---|
| **Three corner markers** | Tell the camera "a QR code is here" and which way up it is | No. Never damage these |
| **Alignment mark** (small fourth square, from version 2 up) | Pins down the far corner so tilt can be corrected | No |
| **Timing lines** (dotted lines between markers) | Help count the cells | Usually safe to lose |
| **Format bits** (beside the markers, stored twice) | Say which mask and error correction level were used | One of the two copies |
| **Data cells** | The link | Only as far as error correction allows |
| **Padding cells** | Filler after the link. Readers skip it | Yes. **This is where the logo goes** |
| **Error correction cells** | Extra maths that rebuilds damaged cells | They follow from the data |
| **Quiet zone** (light border) | Separates the code from its surroundings | Recommended by the standard |

### What the camera does, step by step

1. **It drops colour.** The scanner works on brightness: roughly 30% red, 59% green, 11% blue. Two colours that look different to you can look the same to it. What counts is light against dark.
2. **It turns the picture into black and white.** Each small area gets its own threshold, so a shadow across the page does not matter. A cell that is half dark and half light can fall either way.
3. **It hunts for the corner markers.** Any straight line through the middle of a marker crosses dark, light, dark, light, dark in widths of 1 : 1 : 3 : 1 : 1. That holds at every size and angle, and almost nothing else in the world has it. Three such patterns make a candidate.
4. **It works out the grid.** The distance between markers, divided by the size of a cell, gives the number of cells: 21 x 21 for version 1, and 4 more per side for each version after.
5. **It flattens the perspective.** Three markers and the alignment mark give four points, enough to undo tilt.
6. **It samples the middle of every cell.** Dark is 1, light is 0. **It does not look at the shape of a cell, only at its centre.**
7. **It unmasks and repairs.** The format bits say which mask to remove. Then Reed-Solomon error correction rebuilds damaged groups of 8 cells: about 7% of them at level L, 15% at M, 25% at Q and 30% at H.
8. **It reads the text.** A mode, a length, then the characters. If the text is a link, the phone offers to open it. No server is involved until then.

If any one step fails, nothing happens. The phone gives no error, it just keeps looking.

### What we measured

Theory says what should matter. These tests say how much. We took one ordinary code (version 5, level L), damaged it one way at a time and photographed it 12 ways in simulation with 5 different scanners, so 60 is perfect.

| Change to an ordinary code | Reads of 60 |
|---|---|
| None | 60 |
| Timing lines removed | 60 |
| One copy of the format bits removed | 60 |
| No quiet zone, on solid dark or a busy pattern (markers keep a thin light rim) | 60 |
| Stretched up to 1.35 to 1 | 60 |
| Stretched to 1.55 to 1 | 58 |
| 8 data cells wrong | 60 |
| 16 data cells wrong (more than level L can repair) | **0** |
| **Alignment mark removed** | **35** |

And on real logos:

| Change | Before | After |
|---|---|---|
| Whole cells instead of cells cut by the logo's curves (one code across an open loop) | 26 | 45 |
| The same loop, with bigger cells and its best orientation too | 37 | 51 |
| One strong code in a word instead of four | 32 | 43 |

(Rows were measured at slightly different picture sizes, so compare within a row.)

### The rules this gives us

1. **Never damage the three markers or the alignment mark.** They must land on solid ink.
2. **One cell, one brightness.** Inside the code, cells that the logo's edge would cut in two are squared off. Thin slivers are left alone, which keeps curves smooth.
3. **Big cells beat clever ones.** Use the smallest version that fits. Short links help.
4. **Put the logo in the padding, not in the error correction.** Error correction is for dirt, glare and creases.
5. **One code per picture.** Several codes compete for the camera's attention.
6. **Brightness, not colour.** Dark ink on a light background.
7. **Do not trust one scanner.** Early versions passed two forgiving scanners and failed on a real phone. The app now needs a strict reader to agree as well.

## How this project applies it

1. **Look at the logo.** `analyse()` in `src/compose.js` decides what it is. A *badge* has a solid outline with room for a code. *Strokes* are lettering or an open symbol. *Light* artwork has no ink to work with and goes on a dark plate.
2. **Spare capacity.** `src/qr.js` uses the part of a QR that readers skip. Everything after the link is padding, so those bits are free to choose. Gaussian elimination over the Reed-Solomon code picks values that put dark and light modules where we want them, without spending error correction.
3. **Badges.** The code fills the shape. It may tilt 45 degrees or turn so its corner markers miss lettering. Dots are drawn only where the code disagrees with the artwork.
4. **Strokes.** `src/inside.js` searches orientations, sizes and positions for spots where the corner markers, and the edge that spells the link, land on solid ink. Spare capacity then blanks every module outside the ink. Host names may travel in capitals, which browsers treat the same, because that packs tighter. Format bits are stored twice, so only one copy has to land on ink. `src/strokes.js` then offers two layouts:
   - **Best scan** (default): one code across the entire symbol when its shape allows, stretched up to 1.5 to 1 to match. Otherwise one code in the part that reads best.
   - **Whole logo:** as above, but if no single code fits, one in every letter or tile that can hold it. It looks more even and scans less surely.
   - **One part:** a single code in the letter, tile or side you pick.

   The curved or slanted edges inside the code are then snapped to its grid (rule 2).
5. **Checks.** `src/verify.js` views the finished logo straight on, small, out of focus, tilted and in dim light with two readers: ZXing, and the stricter `@paulmillr/qr`. A check passes only when both read it. For lettering, several positions are photographed and the one read most often wins.

## Tested

`npm test` covers the encoder, the sample logos and the rule that a wordmark's code stays inside its letters. `test/phone_bench.py` photographs each whole logo 12 ways with 5 scanners (ZXing, ZBar, WeChat's phone scanner, jsQR and a strict reader). Reads of 60:

| | Reads |
|---|---|
| Ordinary QR code | 60 |
| Solid sample logos | 43 to 55 |
| Wordmark sample, code inside a letter | 27 |

`test/scan_bench.py` is an older, gentler test. The encoder's plain output matches the Python `qrcode` library bit for bit. Brand logos are trademarks of their owners, so they are not in this repo.

These are simulations: **always test the final file on real iPhones and Android phones.**

## Do the codes expire?

No. The link is stored in the picture itself. There is no redirect service, account or tracking in between, so a code works for as long as the website it names does. The other side of that: a finished code cannot be pointed somewhere else.

## Getting the best result

- **Keep the link short.** Every character uses bits that could have followed the logo.
- **Print a link you control** (`yourcompany.com/go`) that redirects. A printed code cannot be changed; a redirect can, and it lets you count scans.
- Bold, high-contrast logos work best. Fine print inside a logo will pick up dots.
- **Give lettering codes room.** The code sits in a small part of the word, so a wordmark needs to be larger than a badge: often 60 to 110 mm wide, against 25 to 40 mm. The app shows the minimum for each logo.
- Put lettering codes on white or a light colour. They do not scan on dark backgrounds.

## Layout

```
index.html, src/app.js   the web app
src/                     engine (no dependencies, runs in browser and Node)
bin/                     command line, sample generator
test/                    tests and scan benchmark
vendor/                  readers used for the scan checks: ZXing (Apache 2.0, MIT) and @paulmillr/qr (MIT or Apache 2.0)
samples/                 invented logos and their codes
```
