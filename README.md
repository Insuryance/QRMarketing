# QRMarketing

Turn a logo into a QR code. Scan the logo, and your link opens. Two looks, one upload:

| **Full logo** | **Inside the logo** |
|---|---|
| The code covers everything, inside and around the mark | The code lives in the letters or shape itself, with nothing outside |
| **Easiest to scan.** Use it for print, packaging and wordmarks | Closest to your real logo. Use it large, on white |

![Five sample logos in both looks: full on top, inside below](samples/overview.png)

The usual "logo QR" is a square code with a small logo pasted over the middle. Here the logo *is* the code.

## Examples

Point your phone at one and the brand's own website opens.

| | Full logo | Inside the logo |
|:---|:---:|:---:|
| **Google** | <img src="examples/google-qr-full.png" width="230" alt="Google, full look, as a working QR code"> | <img src="examples/google-qr-inside.png" width="230" alt="Google, inside look, as a working QR code"> |
| **Meta** | <img src="examples/meta-qr-full.png" width="230" alt="Meta, full look, as a working QR code"> | <img src="examples/meta-qr-inside.png" width="230" alt="Meta, inside look, as a working QR code"> |
| **Domino's** | <img src="examples/dominos-qr-full.png" width="230" alt="Domino's, full look, as a working QR code"> | <img src="examples/dominos-qr-inside.png" width="230" alt="Domino's, inside look, as a working QR code"> |
| **Amazon** | <img src="examples/amazon-qr-full.png" width="230" alt="Amazon, full look, as a working QR code"> | <img src="examples/amazon-qr-inside.png" width="230" alt="Amazon, inside look, as a working QR code"> |
| **Walmart** | <img src="examples/walmart-qr-full.png" width="230" alt="Walmart, full look, as a working QR code"> | <img src="examples/walmart-qr-inside.png" width="230" alt="Walmart, inside look, as a working QR code"> |

Walmart shows the limit: each ray is so thin that its inside code is tiny. For thin marks, choose Full logo. The app tells you when that is the case.

<sub>Unofficial demos. These logos are trademarks of their owners, who have no connection with this project and have not endorsed it.</sub>

## Make your own

You need [Node.js](https://nodejs.org) 20 or newer. The web app also uses Python 3 as its local server.

**1. Get the code**

```sh
git clone https://github.com/Insuryance/QRMarketing.git
cd QRMarketing
npm install
```

**2. Make a code in the browser**

```sh
npm start
```

Open http://localhost:8080, then:

1. **Choose a logo**: PNG, SVG or JPG. A transparent background works best.
2. **Type the link it opens**, such as `yourcompany.com`. Keep it short.
3. **Pick a look.** Both appear side by side, each already test-scanned.
4. **Adjust it.** Full logo: the background and the logo colour. Inside the logo: which letter or part holds the code.
5. **Save PNG** for posts and websites, or **Save SVG** for print.
6. **Scan the saved file with a real phone** before you share it.

It is a static site with no account. Logos never leave the browser.

**Or make both from the command line**

```sh
node bin/qrlogo.mjs logo.png yourcompany.com --post
```

That writes `logo-qr-full.png` and `logo-qr-inside.png`, square and ready to post, and prints how many of the five scan checks each one passed. The bare logos behind the examples are in `examples/logos`, so you can rebuild them:

```sh
node bin/qrlogo.mjs examples/logos/google.png  https://google.com   -o google-qr.png  --post
node bin/qrlogo.mjs examples/logos/dominos.png https://dominos.com  -o dominos-qr.png --post
node bin/qrlogo.mjs examples/logos/meta.png    https://www.meta.com -o meta-qr.png    --post --style both --tile "#0064E0"
node bin/qrlogo.mjs examples/logos/amazon.png  https://amazon.com   -o amazon-qr.png  --post --style both --tile "#232F3E"
node bin/qrlogo.mjs examples/logos/walmart.png https://walmart.com  -o walmart-qr.png --post --style both --tile "#0053E2" --fill 0.72 --level Q
```

### Command line options

| Option | What it does | Default |
|---|---|---|
| `--style` | `full`, `inside` or `both` | `both` |
| `-o` | Where to save, `.png` or `.svg` | next to you, named after the logo |
| `--post` | White square, ready for X or Instagram | off |
| `--paper` | White margin that follows the logo's shape | off |
| `--size` | Longer side in pixels | `1600` |
| `--tile` | Full: background colour, such as `"#0053E2"`. `none` keeps a solid logo's own shape | suggested from the logo |
| `--mark` | Full: redraws the logo in one colour, such as `"#FFFFFF"` | changed only if it would fade into the tile |
| `--fill` | Full: how much of the tile the logo spans | `0.62` |
| `--part` | Inside: use this letter or tile, `1`, `2`, ... in reading order | the best spot |

<details><summary>Expert options</summary>

| Option | What it does | Default |
|---|---|---|
| `--detail` | QR version, 4 to 20. Higher means finer squares: a clearer logo, a harder scan | `5` full, up to `6` inside |
| `--strength` | 0 (clearest logo) to 1 (easiest scan) | chosen by scan checks |
| `--level` | Error correction `L`, `M`, `Q`, `H` (full look) | `M`, or `Q` when the logo needs it |
| `--shape` | Skips the two looks: `auto`, `inside`, `outline`, `circle`, `square` | off |
| `--spread` | With `--style inside`: `whole` puts a code in every part. Several codes compete, so it scans less surely | `auto` |

</details>

## How a camera reads a QR code

This project follows from one idea: **work out what a camera needs, protect exactly that, and spend everything else on the logo.** So here is the theory first.

### What is in the picture

| Part | What it does | Can the logo touch it? |
|---|---|---|
| **Three corner markers** | Tell the camera "a QR code is here" and which way up it is | No. Never damage these |
| **Alignment mark** (small fourth square, from version 2 up) | Pins down the far corner so tilt can be corrected | No |
| **Timing lines** (dotted lines between markers) | Help count the cells | No. Forgiving readers cope without them, strict ones stop |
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

### What a real phone taught us

An early version scored 47 to 60 out of 60 with five scanners, and then **did not scan on a real phone**. Those scanners were too forgiving. Adding three strict readers (OpenCV's two detectors and BoofCV) showed the problem at once: they read a plain QR code 35 times in 36, and our decorated ones close to 0.

Changing one thing at a time on the same code (an app-icon tile, 36 photographs) showed why:

| What was drawn | Reads of 36 |
|---|---|
| Rounded markers, dots, no border | 0 |
| Square markers | 12 |
| Square markers, whole cells | 24 |
| Square markers, whole cells, a clear border one cell wide | **36** |

The same test on codes inside a logo's strokes (the two OpenCV readers, 12 photographs each):

| What was drawn | Reads of 24 |
|---|---|
| Complete code | 18 |
| Data cells missing within what error correction can repair | 18 |
| **Timing lines missing, everything else complete** | **2** |
| Stretched up to 1.35 to 1 | 23 |

### The rules this gives us

1. **Never damage the markers, the alignment mark or the timing lines.** They must land on solid ink.
2. **Square markers.** Rounding their corners is the quickest way to lose strict readers.
3. **Whole cells, not dots.** They may shrink to about 90% over the artwork, not less.
4. **A clear border, one cell wide,** all the way round. Decoration can start outside it.
5. **Big cells beat clever ones.** Use the smallest version that fits. Short links help.
6. **Put the logo in the padding, not in the error correction.** Error correction is for dirt, glare and creases. A stronger level survives more of those but leaves less padding, so the artwork breaks up. Use it only for logos that need it.
7. **One code per picture.** Several codes compete for the camera's attention.
8. **Brightness, not colour.** Dark ink on a light background, and one tone of ink under the code, not two.
9. **Judge by strict readers, then by a real phone.** A pass from a forgiving scanner proves little.

## How this project applies it

1. **Look at the logo.** `analyse()` in `src/compose.js` decides whether it is a solid shape or an open mark.
2. **Spare capacity.** `src/qr.js` uses the part of a QR that readers skip. Everything after the link is padding, so those bits are free to choose. Gaussian elimination over the Reed-Solomon code picks values that put dark and light cells where we want them, without spending error correction.
3. **Full logo.** A solid shape is used as it is. Anything else, including rings, frames and shapes with a mostly pale face, goes on a tile whose colour `src/tile.js` suggests from the logo. So does a solid shape where the code would span less than about half the width, such as two overlapping circles. The code fills the shape, and cells are drawn only where the code disagrees with the artwork.
4. **Inside the logo.** `src/inside.js` searches orientations, sizes and positions for a spot where the corner markers, the timing lines and the link itself all land on solid ink of one tone. Spare capacity blanks every cell outside the ink. `src/strokes.js` then weaves the same cells through the rest of the mark on the same grid, with a solid rim, so it reads as one piece with a crisp outline. On a solid shape the main colour is the ink and the artwork is left untouched. Host names may travel in capitals, which browsers treat the same, because that packs tighter.
5. **Checks.** `src/verify.js` views the finished logo straight on, small, out of focus, tilted and in dim light with two readers: ZXing, and the stricter `@paulmillr/qr`. A check passes only when both read it. For lettering, several positions are photographed and the one read most often wins. For a full look, eight tougher photographs then decide whether this logo needs stronger error correction.

## Tested

`npm test` covers the encoder, the sample logos and the rule that a wordmark's code stays inside its letters.

`test/phone_bench.py` photographs each whole logo 18 ways with 8 scanners. Four are forgiving (ZXing, ZBar, jsQR, WeChat's) and four strict (`@paulmillr/qr`, two from OpenCV, BoofCV):

| Strict readers, of 72 | Full logo | Inside the logo |
|---|---|---|
| Google | 72 | 57 |
| Meta | 71 | 39 |
| Domino's | 64 | 60 |
| Amazon | 71 | 50 |
| Walmart | 70 | 19 |
| Solid sample logos (heart, shield, orbit, coffee, leaf) | 59 to 70 | 36 to 71 |
| Thin wordmark sample | 72 | 9 |

What was changed to get here, why, and what was tried and dropped is in [CHANGELOG.md](CHANGELOG.md).

A full look is dependable for any logo. An inside look depends on how much solid ink the logo has: the code is small, so the simulated distant shots miss it first. Show it large.

Run it on your own images:

```sh
pip install opencv-python zxing-cpp pyzbar pyboof numpy   # pyzbar needs the zbar library, pyboof needs Java
python3 test/phone_bench.py examples examples/links.json
```

WeChat's scanner is optional and needs its model files. `test/scan_bench.py` is an older, gentler test. The encoder's plain output matches the Python `qrcode` library bit for bit. The brand logos in `examples/` are trademarks of their owners and are there only to show the result.

These are simulations: **always test the final file on real iPhones and Android phones.**

## Do the codes expire?

No. The link is stored in the picture itself. There is no redirect service, account or tracking in between, so a code works for as long as the website it names does. The other side of that: a finished code cannot be pointed somewhere else.

## Getting the best result

- **Keep the link short.** Every character uses bits that could have followed the logo.
- **Print a link you control** (`yourcompany.com/go`) that redirects. A printed code cannot be changed; a redirect can, and it lets you count scans.
- Bold, high-contrast logos work best. Fine print in a full look will pick up cells.
- **Give inside codes room.** The app shows the smallest print size for each one.
- Put inside codes on white or a light colour. They do not scan on dark backgrounds.

## Layout

```
index.html, src/app.js   the web app
src/                     engine (no dependencies, runs in browser and Node)
bin/                     command line, sample generator
test/                    tests and scan benchmark
CHANGELOG.md             every change, its reason and its measured effect
vendor/                  readers used for the scan checks: ZXing (Apache 2.0, MIT) and @paulmillr/qr (MIT or Apache 2.0)
samples/                 invented logos and their codes
examples/                the five brand demos above, with the logos they were made from
```
