# QRMarketing

Turn a logo into a QR code. The logo stays whole, the code takes the logo's outline, and scanning the logo opens your link.

![Sample logos, each one a working QR code](samples/overview.png)

The usual "logo QR" is a square code with a small logo pasted over the middle. Here the logo *is* the code: a round logo gives a round code, a shield gives a shield, a heart gives a heart.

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
| `--shape` | `auto`, `outline`, `circle`, `square` | `auto` |
| `--detail` | QR version, 4 to 20. Higher means finer dots | `6` |
| `--level` | Error correction `L`, `M`, `Q`, `H`. Higher survives more damage, but follows the logo less | `M` |
| `--strength` | 0 (clearest logo) to 1 (easiest scan) | chosen by scan checks |
| `--size` | Longer side in pixels (PNG) | `1600` |

## How it works

1. **Outline.** `src/logo.js` finds the logo's silhouette (from transparency, or by removing a white page) and the largest square that fits inside it. The QR sits there; matching dots fill the rest of the shape. Logos too thin to hold a code, such as wordmarks, go on a plate instead.
2. **A code that follows the logo.** `src/qr.js` uses the QR's own spare capacity. Everything after the link is padding that readers skip, so those bits are free to choose. Gaussian elimination over the Reed-Solomon code picks values that make modules land dark where the logo is dark and light where it is light. About 74% of modules agree with the logo this way, against 50% by chance, **without spending any error correction**.
3. **Dots only where needed.** `src/compose.js` leaves agreeing modules untouched and draws a small dot, in the logo's own colours, on the rest. Dots shrink over artwork and lettering. Dots take the colour of the nearest part of the logo. The code also shifts, shrinks, or turns (including 45 degrees for diamond shapes) inside the shape so its corner markers avoid lettering where they can.
4. **It checks itself.** `src/verify.js` scans the result straight on, small, out of focus, tilted and in dim light, then uses the lightest treatment that passes. If none does, it steps down to larger dots.

## Tested

`npm test` covers the encoder and the sample logos. `python3 test/scan_bench.py samples/out` scans the samples under 13 simulated conditions with independent decoders. Results for the six samples (78 cases):

| Decoder | Styled samples |
|---|---|
| ZXing (C++) | 73 / 78 |
| ZBar | 60 / 78 |
| OpenCV | 0 / 78 |

All five ZXing misses are heavy blur. ZBar also struggles with dim, grainy images, as it does with ordinary QR codes. The encoder's plain output matches the Python `qrcode` library bit for bit. OpenCV's built-in detector does not find dot-styled codes at all, though it reads this encoder's output when drawn as plain squares. These are simulations: **test a printed proof on real iPhones and Android phones before a print run.**

The same benchmark on 29 logo files from 27 well-known brands gave 360 of 377 with ZXing. Those logos are trademarks of their owners, so neither the files nor the codes are in this repo.

## Getting the best result

- **Keep the link short.** Every character uses bits that could have followed the logo.
- **Print a link you control** (`yourcompany.com/go`) that redirects. A printed code cannot be changed; a redirect can, and it lets you count scans.
- Bold, high-contrast logos work best. Fine print inside a logo will pick up dots.
- Leave a little clear space around the shape.

## Layout

```
index.html, src/app.js   the web app
src/                     engine (no dependencies, runs in browser and Node)
bin/                     command line, sample generator
test/                    tests and scan benchmark
vendor/                  ZXing reader used for the scan checks (Apache 2.0)
samples/                 invented logos and their codes
```
