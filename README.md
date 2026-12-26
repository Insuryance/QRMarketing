# QRMarketing

Turn a logo into a QR code. The logo stays whole, the code takes the logo's outline, and scanning the logo opens your link.

![Sample logos, each one a working QR code](samples/overview.png)

The usual "logo QR" is a square code with a small logo pasted over the middle. Here the logo *is* the code. A solid logo (circle, shield, heart) is filled by it. Lettering and open symbols carry it **inside their own strokes**, with nothing around them.

## Examples

Scan one: point your phone at the screen and the brand's own website opens.

| Google | Meta | Domino's |
|:---:|:---:|:---:|
| <img src="examples/google-qr.png" width="260" alt="Google logo as a QR code that opens google.com"> | <img src="examples/meta-qr.png" width="260" alt="Meta logo as a QR code that opens meta.com"> | <img src="examples/dominos-qr.png" width="260" alt="Domino's logo as a QR code that opens dominos.com"> |
| opens google.com | opens www.meta.com | opens dominos.com |

| Amazon | Walmart |
|:---:|:---:|
| <img src="examples/amazon-qr.png" width="260" alt="Amazon logo as a QR code that opens amazon.com"> | <img src="examples/walmart-qr.png" width="260" alt="Walmart logo as a QR code that opens walmart.com"> |
| opens amazon.com | opens walmart.com |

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

1. **Choose a logo**: PNG, SVG or JPG. A PNG or SVG with a transparent background works best.
2. **Type the link it opens**, such as `yourcompany.com`. Keep it short.
3. **Look at the preview.** The scan checks run by themselves. If one fails, move the **Balance** slider, or set the dots to **Large**.
4. Thin logo? Tick **Place the logo on a coloured tile** and pick the brand colour.
5. For lettering, choose where the code goes: **Best scan**, **Whole logo** or **One part**.
6. **Save PNG** for posts and websites, or **Save SVG** for print.
7. **Scan the saved file with a real phone** before you share it.

It is a static site with no account. Logos never leave the browser.

**Or make one from the command line**

The bare logos behind the examples are in `examples/logos`, so you can rebuild every one:

```sh
node bin/qrlogo.mjs examples/logos/google.png  https://google.com   -o google-qr.png  --post
node bin/qrlogo.mjs examples/logos/dominos.png https://dominos.com  -o dominos-qr.png --post
node bin/qrlogo.mjs examples/logos/meta.png    https://www.meta.com -o meta-qr.png    --post --tile "#0064E0" --mark "#FFFFFF"
node bin/qrlogo.mjs examples/logos/amazon.png  https://amazon.com   -o amazon-qr.png  --post --tile "#232F3E" --mark "#FFFFFF"
node bin/qrlogo.mjs examples/logos/walmart.png https://walmart.com  -o walmart-qr.png --post --tile "#0053E2" --fill 0.72
```

Then use your own:

```sh
node bin/qrlogo.mjs logo.png yourcompany.com -o out.png --post
```

It prints whether each of the five scan checks passed.

### Inside the logo, or on a tile?

| | Inside the logo | On a tile |
|---|---|---|
| Looks like | The logo itself, with the code in its thickest part (Google above) | An app icon, with the code filling it (Meta, Amazon, Walmart above) |
| Choose it when | The logo has a wide solid area | The logo is thin, open or lettering |
| Scanning | Good, but the code is small, so show the logo large | **Best** |
| How | Nothing to add, or `--shape inside` | `--tile "#0053E2"`, or tick **Place the logo on a coloured tile** |

If a phone struggles with an inside code, switch to a tile.

### Command line options

| Option | Values | Default |
|---|---|---|
| `--shape` | `auto`, `inside` (in the ink), `outline` (fill the shape), `circle`, `square` | `auto` |
| `--part` | `1`, `2`, ... puts one code in that letter or tile, in reading order | off |
| `--spread` | `auto` (one sure code) or `whole` (every part) | `auto` |
| `--tile` | Places the logo on a rounded square in this colour, such as `"#0053E2"` | off |
| `--mark` | With `--tile`: redraws the logo in one colour, such as `"#FFFFFF"` | own colours |
| `--fill` | With `--tile`: how much of the tile the logo spans | `0.62` |
| `--paper` | Adds a white background with a margin | off |
| `--post` | The same, but square, ready for X or Instagram | off |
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
3. **Whole cells, not dots.** They may shrink to about 80% over the artwork, not less.
4. **A clear border, one cell wide,** all the way round. Decoration can start outside it.
5. **Big cells beat clever ones.** Use the smallest version that fits. Short links help.
6. **Put the logo in the padding, not in the error correction.** Error correction is for dirt, glare and creases.
7. **One code per picture.** Several codes compete for the camera's attention.
8. **Brightness, not colour.** Dark ink on a light background.
9. **Judge by strict readers, then by a real phone.** A pass from a forgiving scanner proves little.

## How this project applies it

1. **Look at the logo.** `analyse()` in `src/compose.js` decides what it is. A *badge* has a solid outline with room for a code. *Strokes* are lettering or an open symbol. *Light* artwork has no ink to work with and goes on a dark plate.
2. **Spare capacity.** `src/qr.js` uses the part of a QR that readers skip. Everything after the link is padding, so those bits are free to choose. Gaussian elimination over the Reed-Solomon code picks values that put dark and light modules where we want them, without spending error correction.
3. **Badges.** The code fills the shape. It may tilt 45 degrees or turn so its corner markers miss lettering. Cells are drawn only where the code disagrees with the artwork.
4. **Strokes.** `src/inside.js` searches orientations, sizes and positions for spots where the corner markers, the timing lines, and the edge that spells the link all land on solid ink. Spare capacity then blanks every module outside the ink. Host names may travel in capitals, which browsers treat the same, because that packs tighter. Format bits are stored twice, so only one copy has to land on ink. `src/strokes.js` then offers two layouts:
   - **Best scan** (default): one code across the entire symbol when its shape allows, stretched up to 1.5 to 1 to match. Otherwise one code in the part that reads best.
   - **Whole logo:** as above, but if no single code fits, one in every letter or tile that can hold it. It looks more even and scans less surely.
   - **One part:** a single code in the letter, tile or side you pick.

   The curved or slanted edges inside the code are then snapped to its grid (rule 3).
5. **Checks.** `src/verify.js` views the finished logo straight on, small, out of focus, tilted and in dim light with two readers: ZXing, and the stricter `@paulmillr/qr`. A check passes only when both read it. For lettering, several positions are photographed and the one read most often wins.

## Tested

`npm test` covers the encoder, the sample logos and the rule that a wordmark's code stays inside its letters.

`test/phone_bench.py` photographs each whole logo 12 ways with 8 scanners. Four are forgiving (ZXing, ZBar, jsQR, WeChat's) and four strict (`@paulmillr/qr`, two from OpenCV, BoofCV):

| | Strict readers, of 48 | All, of 96 |
|---|---|---|
| Meta, Amazon, Walmart (tile) | 45 to 47 | 93 to 95 |
| Google (inside the G) | 43 | 89 |
| Domino's (inside one tile) | 39 | 87 |
| Solid sample logos | 40 to 45 | 88 to 93 |
| Wordmark sample, code inside one letter | **14** | 29 |

The wordmark is the weak spot: a code inside one letter of a long word is tiny. Put wordmarks on a tile.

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
- Bold, high-contrast logos work best. Fine print inside a logo will pick up cells.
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
examples/                the five brand demos above, with the logos they were made from
```
