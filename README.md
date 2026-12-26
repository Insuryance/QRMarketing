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
| `--part` | `1`, `2`, ... puts one code in that letter or tile, in reading order | whole logo |
| `--paper` | Adds a white background with a margin | off |
| `--detail` | QR version, 4 to 20. Higher means finer dots | `6` |
| `--level` | Error correction `L`, `M`, `Q`, `H`. Higher survives more damage, but follows the logo less | `M` |
| `--strength` | 0 (clearest logo) to 1 (easiest scan) | chosen by scan checks |
| `--size` | Longer side in pixels (PNG) | `1600` |

## How it works

1. **Look at the logo.** `analyse()` in `src/compose.js` decides what it is. A *badge* has a solid outline with room for a code. *Strokes* are lettering or an open symbol. *Light* artwork has no ink to work with and goes on a dark plate.
2. **Spare capacity.** `src/qr.js` uses the part of a QR that readers skip. Everything after the link is padding, so those bits are free to choose. Gaussian elimination over the Reed-Solomon code picks values that put dark and light modules where we want them, without spending error correction.
3. **Badges.** The code fills the shape. It may tilt 45 degrees or turn so its corner markers miss lettering. Dots are drawn only where the code disagrees with the artwork.
4. **Strokes.** `src/inside.js` searches orientations, sizes and positions for spots where the corner markers, and the edge that spells the link, land on solid ink. Spare capacity then blanks every module outside the ink. Host names may travel in capitals, which browsers treat the same, because that packs tighter. Format bits are stored twice, so only one copy has to land on ink. `src/strokes.js` then offers two layouts:
   - **Whole logo:** one code across the entire symbol when its shape allows, stretched up to 1.5 to 1 to match (in our tests scanners read a stretched code as well as a square one). Otherwise one working code in every letter or tile that can hold one.
   - **One part:** a single code in the letter, tile or side you pick.
5. **Checks.** `src/verify.js` scans the result straight on, small, out of focus, tilted and in dim light with two readers (ZXing's JavaScript and C++ versions). For lettering, each promising spot is also photographed as part of the whole logo, and the spot read most often wins. Darker ink is preferred, and light cells are drawn full size because cameras blur small dots away.

## Tested

`npm test` covers the encoder, the sample logos and the rule that a wordmark's code stays inside its letters. `python3 test/scan_bench.py samples/out samples/links.json` scans the samples under 13 simulated conditions, all at the same dot size:

`test/phone_bench.py` is the stricter one. It photographs the *whole logo* at a fixed width, so a small code gets no help, and it can use WeChat's phone scanner as well as ZXing and ZBar. Reads out of 36 (12 shots, 3 scanners):

| | Reads |
|---|---|
| Ordinary QR code | 36 |
| Solid samples (shield, circles, heart, square) | 33 to 36 |
| Wordmark sample, codes inside the letters | 11 |

A real camera failed on early lettering codes, which this benchmark reproduces. Solid shapes behave almost like an ordinary QR. Bold lettering is usable when large and seen close. Thin lettering is not dependable; put it on a solid banner or badge instead. The encoder's plain output matches the Python `qrcode` library bit for bit. Brand logos are trademarks of their owners, so they are not in this repo.

These are simulations: **test a printed proof on real iPhones and Android phones before a print run.**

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
vendor/                  ZXing readers used for the scan checks (Apache 2.0 and MIT)
samples/                 invented logos and their codes
```
