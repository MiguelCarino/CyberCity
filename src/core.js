/* CyberCity core — frame buffers, palette, glyph table, seeded noise, safe writes. */
var CC = (function () {
  'use strict';

  // Palette measured off the reference frames: two pillars (sodium amber, screen azure)
  // and three narrow accents, plus the eight-swatch extension below. Brightness is NOT
  // baked in here — `lum` scales these, and the two ladders decide how far it can get.
  var PALETTE = [
    [216, 232, 74],   //  0 amber   — sodium streetlight, the first pillar
    [ 74, 168, 232],  //  1 azure   — screenlight, the second pillar
    [224, 114, 74],   //  2 ember   — accent district, warning lamps
    [ 42, 197, 147],  //  3 spring  — accent district, foliage, transit
    [130, 86, 230],   //  4 violet  — rare; screens and signage only. Was 186,64,232, which is hue
                      //              288 — magenta, and with the bloom on top of it a blade sign in
                      //              it printed as hot pink across the top of the frame. The rule is
                      //              three NARROW accents and no magenta ever, so the swatch is
                      //              walked round to hue 257: unmistakably violet, never pink.
    [216, 226, 236],  //  5 white   — pavement, rails, structure
    [255, 92, 92],    //  6 red     — aerial lamps, stop signals
    [ 62,  98, 138],  //  7 slate   — unlit concrete and far haze. Deliberately NOT grey: it is the
                      //              most numerous swatch in the frame (a third of every lit cell),
                      //              so at 120,150,180 it printed a wash of neutral haze over the
                      //              whole picture — exactly the grey the distance must never fade
                      //              to. The same value read as cold structure lit by screenlight
                      //              carries the facades without ever competing with the pillars.
    [255, 214, 120],  //  8 warm    — interior spill, windows with someone home
    [ 90, 240, 255],  //  9 ice     — holo, glass, rain highlight
    [255, 255, 255],  // 10 pure    — specular hits only, use sparingly
    [ 40,  50,  66],  // 11 shadow  — occluded structure that must still read
    /* ---- the extension ------------------------------------------------------------------------
     * Eight more, appended and never inserted: every swatch index in this tree is a literal in
     * some other file (surfaces.js's L_LOW/L_LIT/L_HOT, ads.js's PEAK, signage.js's MIN_C/MIN_R
     * are all arrays indexed by palette slot), so 0..11 are frozen and the only safe growth is
     * off the end. They are the swatches the first twelve could not spell: there was no neutral
     * grey at all (slate is deliberately blue and says so), no brown, no green that is not an
     * ACCENT (spring is listed as foliage and is fitted as a district accent — it cannot carry a
     * hedge without leading the frame), and nothing warm-metal. FIVE of the eight are SURFACES —
     * stone, timber, sand, moss and indigo, which is what the daylight worlds are actually made
     * of — and three are SIGNAGE: jade, rose and gold. That split is not decoration, it is the
     * thing ladder() switches on further down; a swatch put in the wrong half blends against
     * the wrong curve through dawn and dusk, and there is no other place that mistake shows. */
    [156, 162, 170],  // 12 stone   — neutral mid-grey: daylight concrete, unlit rock, regolith,
                      //              dust. The swatch slate refuses to be. Its max channel is 170
                      //              against slate's 138, so at equal gain it prints the brighter
                      //              of the two, which is the whole point of having it
    [150,  98,  58],  // 13 timber  — weathered board, mud brick, dirt, leather, rust-earth. Warm
                      //              and DARK on purpose: a board in shade must not compete with
                      //              the same board in sun, which is `sand`
    [216, 186, 132],  // 14 sand    — pale tan: sunlit dust, the crown of a dirt road, bone, adobe
                      //              in sun. The desert's white, and it is a pigment rather than a
                      //              brightness — the ladder is what keeps it under white
    [ 26, 148, 138],  // 15 jade    — deep teal: tilework, oxidised copper, transit livery,
                      //              planting light. Tops out at 148, so it is narrow by pigment
                      //              before the ladder touches it
    [238, 102, 150],  // 16 rose    — pink neon. SIGNAGE AND SCREENS ONLY, and the one swatch in
                      //              this file that carries a prohibition: hue 337 with this
                      //              build's bloom over it is exactly the failure that walked
                      //              violet off magenta (see slot 4). It is licensed for small
                      //              cells and its gain, the lowest in the table, is what makes
                      //              "small" enforceable rather than a note
    [240, 176,  72],  // 17 gold    — brass and gilding: sign frames, lamp housings, warm metal.
                      //              Not a second amber — amber is a sodium DISCHARGE and peaks
                      //              in the green (216,232,74); gold peaks in the red and reads
                      //              as metal being lit rather than as something emitting
    [ 92, 126,  74],  // 18 moss    — dull green: planting, algae on concrete, sage, canvas. The
                      //              darkest pigment in the table after shadow, which is what a
                      //              leaf in ordinary light actually is
    [ 58,  70, 142],  // 19 indigo  — deep blue: night glass, shade with sky in it, dusk haze. The
                      //              shade swatch for a world that has a sky in it, where `shadow`
                      //              is the shade swatch for a world that has none
    /* ---- and one more, for the same reason the eight above exist -----------------------------
     * A swatch the first twenty could not spell: PALE PINK AS A SURFACE. The palette already has a
     * pink — `rose` at slot 16 — and it is the wrong object. rose is a TUBE: hue 337 at 57%
     * saturation, gain-bounded to 0.20/0.18 (the lowest pair in either table) precisely so a large
     * area of it can never clear the hot line and take the bloom with it, because that is the
     * failure that walked `violet` off magenta. Every one of those constraints is correct for
     * signage and every one of them is wrong for a cherry in blossom, which is not a light source,
     * is lit by the sky like any other surface, and covers three hundred cells of a frame.
     *
     * THE PIGMENT IS DESATURATED ON PURPOSE, and that is what makes it safe where rose is not.
     * 240,168,196 is 30% saturation against rose's 57%: under this build's bloom it bleeds toward
     * WHITE-pink, not toward magenta, so it does not reopen the failure the rose bound exists to
     * close. It is also the more honest flower — someiyoshino photographs as a pale pink mass with
     * white in it, which is why the previous pass's white+sand crown was a defensible reading of
     * it even though it was not the one asked for.
     *
     * It blends on the SKY curve and not the sun, without an edit to ladder(), because the source
     * test there is a membership list of things that EMIT and this does not emit. That is the right
     * answer as well as the free one: blossom is lit by the whole hemisphere from first light, like
     * stone, timber, sand, moss and indigo, and putting it on the sun curve would hold its night
     * gain through the whole of dawn. */
    [240, 168, 196]   // 20 blossom — pale pink SURFACE: sakura, and the first pink in this table
                      //              that is allowed to cover area. See the note above for why it
                      //              is not `rose` and must never be swapped for it
  ];
  var P = { amber:0, azure:1, ember:2, spring:3, violet:4, white:5, red:6,
            slate:7, warm:8, ice:9, pure:10, shadow:11,
            stone:12, timber:13, sand:14, jade:15, rose:16, gold:17, moss:18, indigo:19,
            blossom:20 };

  // Glyph table. Index 0 must stay blank — the frame is cleared to it.
  var GLYPHS = " .,:;'\"`^~-_=+*|/\\()[]{}<>!?#%&$@8OoQ0XZWMNHUVAKY".split('');
  var GI = {};
  for (var i = 0; i < GLYPHS.length; i++) GI[GLYPHS[i]] = i;
  function g(c) { var v = GI[c]; return v === undefined ? 0 : v; }

  function makeFrame(cols, rows) {
    var n = cols * rows;
    return {
      cols: cols, rows: rows, n: n,
      ch:   new Uint8Array(n),
      col:  new Uint8Array(n),
      lum:  new Uint8Array(n),
      dist: new Float32Array(n),
      kind: new Uint8Array(n),
      under: new Uint8ClampedArray(n * 3),  // the underpainting: see CC.Compose, the one writer
      /* Both declared here although other modules write them — D by raycast.js, uon by
       * Compose.post — so the frame has its whole shape from birth: a field added on the first
       * render changes the object's hidden class under every hot loop that reads it. */
      D: 1, uon: false
    };
  }

  function clearFrame(f) {
    f.ch.fill(0); f.col.fill(0); f.lum.fill(0); f.kind.fill(0);
    f.dist.fill(Infinity);
    if (W0 && W0.f === f) W0.f = null;   // a new frame: the underpainting's world snapshot is spent
  }

  // The only sanctioned write. Depth-tests so elements can never punch through a wall.
  function put(f, x, y, chIdx, colIdx, lum, dist, kind) {
    x = x | 0; y = y | 0;
    if (x < 0 || y < 0 || x >= f.cols || y >= f.rows) return false;
    var i = y * f.cols + x;
    if (!(dist < f.dist[i])) return false;
    f.ch[i] = chIdx; f.col[i] = colIdx;
    f.lum[i] = lum < 0 ? 0 : (lum > 255 ? 255 : lum | 0);
    f.dist[i] = dist; f.kind[i] = kind === undefined ? 3 : kind;
    return true;
  }

  // Unconditional write for the world pass, which owns the buffer and paints back-to-front.
  function poke(f, i, chIdx, colIdx, lum, dist, kind) {
    f.ch[i] = chIdx; f.col[i] = colIdx;
    f.lum[i] = lum < 0 ? 0 : (lum > 255 ? 255 : lum | 0);
    f.dist[i] = dist; f.kind[i] = kind;
  }

  /* ---- deterministic noise --------------------------------------------
   * Every multiply is Math.imul, and that is not a micro-optimisation — it is correctness.
   * With `*`, `x * 374761393` leaves the 2^53 mantissa the moment |x| passes ~2.4e7 and the
   * low bits, which are the ONLY bits (h >>> 13) and (h >>> 16) go on to mix, are quietly
   * rounded away. The symptom is not noise that looks slightly different; it is per-lot random
   * streams that COLLAPSE — at seed 2e9 the offsets S+601..S+615 used to land in just two
   * distinct streams, and 512 adjacent seeds gave 4 distinct cities. imul keeps the product
   * exact modulo 2^32, which is the arithmetic this hash was designed in.
   *
   * THE FINALIZER IS TWO ROUNDS AND THAT IS ALSO CORRECTNESS, not paranoia. imul(s, 2147483647)
   * is exactly (s << 31) - s, so changing the seed by a small constant changes the mixer's input
   * by that same small constant, and ONE multiply-xorshift round does not hide a small additive
   * offset. Measured over 24 base seeds x 8000 samples (noise floor 0.008): the old single round
   * gave mean |correlation| 0.78 at seed delta 64, 0.64 at 128, 0.48 at 32, and exceeded 0.04 for
   * 80 of the first 160 deltas. That is not an abstract worry, because this file's callers get
   * their "independent" streams by adding a SMALL constant to the seed — S+101, S+211, S+307 and
   * so on — and 389 of the 1026 stream pairs those offsets actually produce measured above 0.05,
   * worst 0.448 (S+211 against S+307). Two supposedly separate ambient systems were drawing the
   * same numbers. With the second round every one of those pairs sits at the noise floor (worst
   * 0.049) and the seed-delta sweep is flat at 0.007-0.011 out to delta 256. The cost is one imul
   * and one xorshift per call, measured at ~5% of hash2's own time, and hash2 is not the render
   * loop's bottleneck. elements/signage.js's hk() — vary the COORDINATE by a large odd offset
   * rather than the seed by a small one — was written to dodge exactly this and is still the
   * belt-and-braces convention, but it is no longer the only thing standing between the build
   * and correlated streams. */
  function hash2(x, y, s) {
    var h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) +
             Math.imul(s | 0, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function hash1(x, s) { return hash2(x, 0, s); }
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function vnoise(x, s) {          // 1D value noise, for sways and flicker
    var i = Math.floor(x), f = x - i;
    return lerp(hash1(i, s), hash1(i + 1, s), smooth(f));
  }

  /* ---- exposure -------------------------------------------------------
   * The city was a full stop under-exposed: 82-85% of the frame was pure black against a
   * reference that sits at 54-60%, and the lum histogram explained why — 60% of every lit cell
   * landed under 32/255, which is a glyph drawn in a colour nobody can see. The surfaces were
   * not wrong, the print was. So this is a print stage, not a retouch: one curve over the
   * finished frame, applied exactly once, after the world pass and every element.
   *
   * Three things happen per cell, all of them in a lookup table built once at load:
   *
   *   1. a per-swatch EXPOSURE weight. This is the TONAL LADDER and it is the most powerful
   *      control in the file: `gain` multiplies lum before the curve, so gain*255 is the ceiling
   *      a swatch can ever print at, and no amount of light upstream gets a swatch past its own
   *      ceiling. The ladder therefore decides which swatches are allowed to be the brightest
   *      thing on screen. The rule it now encodes: LIGHT OUTRANKS STRUCTURE. The two pillars
   *      (sodium amber, screen azure) must be able to reach the top of the lit range; the three
   *      narrow accents must not out-top the pillars; white and warm are surfaces lit by that
   *      light and sit below it; slate and shadow are unlit concrete and sit below everything.
   *
   *   2. a gamma lift, which is where the stop comes from, with a KNEE that crushes the bottom
   *      instead of lifting it. A plain gamma would drag the 1-10 lum dither out of the dark and
   *      the whole frame would go to grey fog; below the knee the curve bends the other way and
   *      those cells stay black. The knee bites on x = lum*gain/255, so its lum threshold is
   *      GAIN-DEPENDENT — see the KNEE comment below, which used to quote one number as if it
   *      were the same for every swatch.
   *
   *   3. the lift fades out with DEPTH. Distant geometry must fade to BLACK, never to grey, and
   *      Surf.fog earns that in linear light — pushing a fixed x^0.33 over the top of it would
   *      hand the far end of the street its brightness back as haze. Far cells get gamma 1, so
   *      fog's ramp survives untouched and only the near and middle ground open up.
   *
   *   4. a SHOULDER on the highlights, so a swatch can be pushed hard without going flat.
   *
   * Everything upstream keeps reading and writing plain linear lum, which matters: optics.js
   * does read-modify-write gain passes on the frame, and a curve inside put()/poke() would
   * compound through every one of them.
   *
   * These weights are CALIBRATION, not taste: they were fitted by rendering a fixed set of
   * seeds and frames through tools/headless.cjs + tools/topng.py and measuring the printed
   * frame — share of lit energy per swatch, and the proportion of the picture that is pure
   * black. They therefore describe THIS surfaces.js. If the surfaces change what they paint,
   * re-measure and refit; do not adjust them by eye.
   *
   * AND MEASURE THEM OVER A WIDE SAMPLE, because the previous fit was taken over four seeds
   * (3/7/42/99) and this paragraph then asserted, for two rounds, a pillar balance that is true
   * on those four seeds and false everywhere else. The sample below is 32 seeds on a fixed
   * arithmetic rule — 3001 + 137k for k = 0..31 — crossed with frames 600/6000/12000/18000 at
   * 400x100, 128 warm frames rendered through tools/headless.cjs into a fresh directory, plus a
   * 24-seed hold-out on an unrelated rule (9001 + 211k). Four seeds cannot see a distribution and
   * a mean cannot see a spread; quote both or the next reader inherits this same bug.
   *
   * THE LADDER WAS INVERTED AND IT IS THE REASON THE CITY READ AS TEXTURE. The previous table
   * printed, at lum 255 and the near depth bucket: red 243, pure 237, white 228, ice 224, ember
   * 218, warm 204, violet 200, spring 195, azure 156, slate 137, amber 126, shadow 66. Both
   * pillars sat at the BOTTOM of the lit range and structure sat on top of them. Over the
   * canonical 16-frame sweep (seeds 3/7/42/99 x frames 600/3000/9000/18000 at 400x100, through
   * tools/headless.cjs) that produced ZERO amber cells and ZERO azure cells above v=170 in any
   * frame, while white, warm, ember, spring, red and ice all had hot cells. Measured on the near
   * ground (depth 12-25 world units, all 16 frames pooled) white printed 166.5 against azure
   * 105.3 and amber 80.6 — the swatch documented three lines below as "structure, not light" was
   * printing twice as bright as the first pillar on the same depth plane.
   *
   * The claim this paragraph used to make — that the weights "redistribute colour without moving
   * the stop" and that GAMMA and KNEE are the real brightness controls — is false, and it was
   * believed because it was checked against black%, which cannot see it. Swept over the same 16
   * frames: GAMMA 0.33 -> 0.75 moves black 41.30% -> 41.65% while the muddy 9-119 band RISES to
   * 53% and the hot tail COLLAPSES 1.86% -> 0.62%. KNEE 0.055 -> 0.24 drops mid to 37.6% and
   * leaves hot at exactly 1.86% — a knee can delete a shadow, never create a highlight. SHOULDER
   * 0.45 vs 0.90 is a no-op to 0.01 points, because almost nothing except slate ever reached it.
   * EXPOSURE alone, curve untouched, moved mid 51.1% -> 31.5% and hot 1.86% -> 3.29%. black% was
   * blind to all twelve settings because it is pinned by `blank` (glyph 0 or lum 0, which the
   * curve never touches) and `blank` sat at 41.2-41.7% under every one of them.
   *
   * SO THE NUMBERS TO MEASURE ARE NOT black%. They are the share of the frame in the muddy band
   * v=9-119 (28.4%, target under 30%) and the share above v=170 (3.86%, target 3.5-5%). A frame
   * can be 60% black and read beautifully — the strongest composition in the sweep is also one of
   * its blackest — and it can be 40% black and read as flat texture.
   *
   * AND black% NOW MEANS TWO DIFFERENT THINGS, which is worth stating because the old "40-55%"
   * band is quoted in briefs as though it still meant one. tools/metrics.py reports `blank` (no
   * glyph, or lum 0 — the curve cannot touch it) at 41.6% and `black(v<9)` (blank PLUS every cell
   * the print takes below visibility) at 56.8%. Those were the same number when KNEE was 0.055
   * and slate's gain was 2.00; raising the knee to 0.075 is what split them, and the 15.2 points
   * between them are the far haze being crushed to black on purpose — the doctrine is that
   * distance fades to BLACK, never to grey. 41.6% sits inside the 40-55% band and 56.8% sits
   * inside the 54-60% this comment's own opening quotes off the reference frames. Neither is out
   * of calibration; they are two censuses of the same picture, and a target has to name which.
   *
   * PILLAR BALANCE — READ THIS BEFORE TOUCHING EXPOSURE[0] OR EXPOSURE[1]. Over the 128 frames
   * the pillars take amber 45.3% and azure 35.6% of lit energy, i.e. the pillar pair splits
   * 56.0/44.0. THE PER-FRAME SPREAD IS THE REAL NUMBER AND IT IS ENORMOUS: amber runs 7.8% to
   * 95.0% of lit energy (median 46.0) and azure 3.6% to 75.9% (median 34.1), the per-frame
   * amber:azure ratio runs 0.10 to 26.3 with a median of 1.32, and only 46% of frames have the
   * two within a factor of two of each other. Pooled by seed it is 0.34 to 4.16. A previous
   * revision of this comment reported the pillars "within two points of each other"; that was
   * measured over seeds 3/7/42/99 and is false on every wider sample.
   *
   * THAT SPREAD IS NOT THIS FILE'S TO FIX AND NO SETTING OF THIS TABLE MOVES IT. Measured over
   * the same 128 frames: amber paints 557,598 cells against azure's 387,933, a 1.44:1 COVERAGE
   * ratio, and the correlation between a frame's log cell-count ratio and its log lit-energy
   * ratio is 0.997. The print is already the only thing holding the gap below coverage — amber
   * prints at a mean 131 against azure's 159 on the cells that count as lit. Sweeping every knob
   * in this file over its whole feasible range moves the mean |log2 ratio| only between 1.15 and
   * 1.32, because the gain enters the curve under an exponent of 0.33-1.00: a 2.2x change of
   * EXPOSURE[amber] (0.28 -> 0.62) moves amber's pooled share by 1.25x and nothing else. Which
   * districts a walk passes through is decided in city.js, and how many cells of each swatch a
   * facade paints is decided in surfaces.js (the window-hue roll alone is 42% amber against 30%
   * azure, and SHOP leans a district's shopfronts onto its own pillar). Bending this curve to
   * hide that is exactly how the table came to be overfitted; fix it there or leave it.
   *
   * WHAT THE REFIT DID FIX, all measured on the same 128 frames with only this file swapped:
   *   - the ladder, below, which had five swatches printing above the first pillar;
   *   - white's max share of a frame's lit energy 36.6% -> 32.4% and its ceiling 174 -> 151, so
   *     the white wall that was the brightest object in s4645_f18000 is grey structure again;
   *   - warm outranking a pillar 22/128 frames -> 17/128, pooled 11.1% -> 9.3%;
   *   - frames led by something that is neither pillar 6/128 -> 3/128;
   *   - ember's max share 33.8% -> 29.1% and its ceiling 203 -> 163, which is the print-side half
   *     of the accent-leads-the-frame bug city.js measured and could not bound from its side;
   *   - the pillar split 57.4/42.6 -> 56.0/44.0 and the median ratio 1.39 -> 1.32. That is the
   *     whole of what the centre had left in it at no cost to the ladder, and it is small.
   * Costs: hot 3.73% -> 3.86% (in band), muddy 28.8% -> 28.4%, black and blank unmoved.
   *
   * EXPOSURE IS NOT PRIVATE TO THIS FILE, so a refit is not a print-only change however much this
   * comment would like it to be: elements/optics.js's `mistfar` reads CC.EXPOSURE to rescale a
   * warm cell's lum when it repaints it to slate, on purpose, so that the hue swap costs the frame
   * no printed energy. Refitting therefore moves what that element writes, which moves the frame
   * an element measures, which moves the next tick — an offline table sweep is not exactly the
   * shipped walk. Measured, over the 32 most mist-loaded frames of the sweep (mistfar does nothing
   * in the other five skies): 0.53% of cells move before the print and every reported statistic
   * moves by at most 0.03 of a point, slate's own share being the largest. Small, but it is the
   * reason a refit has to be confirmed by re-rendering and not only by re-printing.
   *
   * A LEVER THAT WOULD DO MORE AND IS DELIBERATELY NOT SHIPPED. Amber's share and amber's ceiling
   * are the same knob here, so the two things wrong with amber pull opposite ways: amber-dominant
   * frames are also the COLDEST frames (the 12 frames with the least hot tail average 53.2% amber
   * and 0.87% hot against the 3.5-5 target, because amber's ceiling barely clears the hot line),
   * yet raising amber's gain to fix that raises its share too. Giving KNEE a per-swatch entry
   * separates them: amber at gain 0.72 with its own knee at 0.26 holds the share at 43.8% while
   * the hot tail goes 3.73% -> 6.91% and amber-frame hot 2.40% -> 7.03%. It was measured, it
   * works, and it is a new mechanism rather than a recalibration of an existing one, so it is
   * recorded here for whoever owns that decision instead of being slipped in under a refit. */
  /* THE LADDER. Printed ceilings under this table (lum 255, near bucket, scaled by the swatch's
   * own pigment): pure 234, azure 220, red 206, amber 180, ice 175, warm 167, ember 163, spring
   * 163, violet 154, white 151, slate 114, shadow 60.
   *
   * THE RULE, which the previous table stated and then broke in five places (ember 203, ice 209,
   * warm 195, violet 179 and red 214 all sat above the first pillar's 177): only `pure` and `red`
   * — a specular return and an actual lamp — may print above a pillar, and neither may print
   * above the HIGHER pillar. Every accent, and every surface that is merely lit by the pillars,
   * sits under the LOWER one. Read it as four tiers: specular and lamps; the two pillars; the
   * narrow accents and the lit surfaces beneath them; unlit concrete at the bottom.
   *
   * The 40-point gap between the two pillars is not sloppiness, it is the correction: amber
   * paints 1.44 cells for every azure cell (see PILLAR BALANCE above), so the more numerous
   * pigment gets the lower ceiling and the two arrive at comparable presence. Both still clear
   * the v=170 hot line, which is what "the pillars own the top of the lit range" has to mean.
   *
   * THE EIGHT NEW SWATCHES, measured the same way and reported to the same convention (the LUT
   * value at lum 255 in bucket 0, times the swatch's own max channel over 255): gold 157, sand
   * 138, jade 134, rose 131, stone 122, indigo 115, timber 111, moss 94. Not one of them reaches
   * the lower pillar, which is the ladder rule holding: the extension added no light, it added
   * SURFACES, and five of the eight sit in the slate-to-white band where structure belongs.
   *
   * A note on the convention, because the twelve figures above and the eight here were computed
   * by different hands. Re-measuring the original twelve with the script that fitted the eight
   * reproduces them to within one unit — amber 179 for 180, azure 219 for 220, everything else
   * exact — the difference being where the rounding falls between the LUT and the pigment scale.
   * The numbers are directly comparable; do not chase the unit. */
  var EXPOSURE = [
    0.50,   //  0 amber   — the first pillar, ceiling 180. The gain has a HARD FLOOR just under it
            //              and it is not a preference: at 0.44 the ceiling is 171 and at 0.42 it
            //              is 165, which is under the v=170 hot line, and amber is the swatch
            //              that decides whether an amber-district frame has any highlight at all
            //              (the 12 coldest frames of 128 average 62.9% amber and 0.87% hot). It
            //              also has a soft ceiling above: pushed to 0.62 the amber slabs that
            //              already fill those frames simply get yellower — rendered and looked at
            //              on s6700_f12000, which is 95% amber, and the picture got worse while
            //              every statistic improved. Amber is the most numerous lit swatch by
            //              1.44:1, so it takes the lowest gain of the lit tier; that is the
            //              coverage being corrected for, not the pillar being held down
    1.00,   //  1 azure   — the second pillar, ceiling 220. Higher than amber for the coverage
            //              reason above, not because the pigment is dimmer — amber and azure have
            //              the SAME max channel (232), so equal ceilings would mean equal gains
            //              and the split would go straight back to the raw 1.44:1. Raised from
            //              0.82 for the last of the centring that was available: it buys the
            //              pillar split 56.6/43.4 -> 56.0/44.0. Past here the return collapses
            //              (the cells are over the SHOULDER) and the frames that are already
            //              azure-led start to glare — at 1.10 the hottest frame in the sweep goes
            //              to 18.8% of cells above v=170 and the near screens read as a flat wall
            //              of blue rather than as windows
    0.42,   //  2 ember   — NARROW accent, ceiling 163, under the lower pillar. It was 0.80 for a
            //              ceiling of 203, ABOVE the first pillar's 177, and that is the print
            //              side of the bug city.js measured from the other end: in the near depth
            //              bucket ember printed a median 175.7 against amber's 139.2 in the SAME
            //              frame, so a small ember district on the near wall became the subject
            //              of the picture. Six district-table levers were swept in city.js and
            //              none of them bounded it, because dimming a slab that already fills the
            //              frame moves numerator and denominator together; the ceiling does bound
            //              it, and only in the frames that were failing
    0.60,   //  3 spring  — narrow accent, ceiling 163. It was once the highest weight in the whole
            //              table at 1.55, applied to the rarest accent, and wherever a spring
            //              district came into view it detonated. THE RULE: no accent's ceiling
            //              may exceed the LOWER pillar's, or the accent becomes the focal point
            //              of every frame its district appears in. Spring still reaches 24.4% of
            //              a frame's lit energy at its worst, which is coverage and belongs to
            //              whichever element paints that mass, not to this table
    0.34,   //  4 violet  — narrow accent, ceiling 154, and the one that goes gaudy the instant it
            //              is indulged: at the old 0.50 it printed 179, over the first pillar,
            //              and s5467_f6000 carries a violet slab across the top-left corner
            //              holding 24.9% of the frame's lit energy. The ceiling stops it leading;
            //              the slab itself is a paint fact
    0.30,   //  5 white   — structure, not light, and finally printed like it: ceiling 151, well
            //              under both pillars. At 1.15 it printed 228 and was the brightest broad
            //              swatch in the frame; at 0.44 it still printed 174, one point under the
            //              first pillar, and in s4645_f18000 a white wall was the brightest object
            //              on screen with 36.6% of the frame's lit energy. Specular hits belong to
            //              `pure`; white is the thing the light lands on. Worst-frame share is now
            //              32.4% and white leads no frame in the sweep
    0.56,   //  6 red     — aerial lamps read at their own brightness or they are not lamps, so red
            //              is allowed above the pillars — but not above the HIGHER one, which 0.62
            //              was (214 against azure's 211). At 206 it still tops amber, which is the
            //              point of a lamp, and cannot top a wall of screens. At 1.05 it printed
            //              243 and the single brightest object in the entire reference sweep was
            //              not a lamp at all but a red facade wall
    0.60,   //  7 slate   — unlit concrete. It was at 2.00 "for coverage", and 2.00 is past the
            //              SHOULDER, which silently cancelled its depth fade: slate printed 137.5
            //              at the near plane and 136.9 at the fog wall, a 0.4% fade, on 36% of
            //              every painted cell. That is why the canyon did not read — the
            //              geometry was there, the luminance gradient that lets an eye see it was
            //              not. INVARIANT: a swatch that is coverage rather than light must keep
            //              gain*lum under SHOULDER across the lums it actually gets written at,
            //              or it loses the one cue that makes far things far. At 2.00 slate was
            //              over it from lum 79 up, which is most of a facade. Coverage itself is
            //              untouched, because coverage is which cells surfaces.js paints and not
            //              how bright they print: `blank` moved 43.3% -> 42.3% over the sweep, so
            //              the facades are still slabs and not lattices
    0.32,   //  8 warm    — interior spill. At 30-38% it was a third pillar, and a yellow one; at
            //              0.48 it was still printing 195, above the first pillar's 177, and it
            //              outranked a pillar outright in 22 of 128 frames while reading to the
            //              eye as more amber. Ceiling 167 and 17 of 128, which is as far as a
            //              ceiling can take it: the frames where warm leads are frames standing
            //              in front of a lit interior, and that is surfaces.js's massing, not a
            //              print fault
    0.36,   //  9 ice     — rain highlight; belongs with azure. A GLINT, never a surface, and the
            //              old ceiling of 208 made it a surface: it sat above BOTH the first
            //              pillar and every accent on the strength of being rare, which is the
            //              same argument that put spring at 1.55. Rarity bounds how many cells a
            //              swatch owns, never how bright the frame's brightest thing is. At 175 it
            //              is still the top of the accent tier, still reads as a glint against wet
            //              road, and takes at most 2.7% of a frame's lit energy
    0.85,   // 10 pure    — specular only; it is already at the top of the scale
    0.80,   // 11 shadow  — occluded structure must READ as occluded structure, not as a hole, and
            //              this one is deliberately NOT 0.60. shadow's pigment tops out at 66, so
            //              unlike slate it was never in the inverted ladder and could not compete
            //              with a pillar at any gain; its only real fault at 2.60 was the same
            //              fade cancellation, since from lum 61 up it sat past the SHOULDER, and
            //              it is 24% of every painted cell. At 0.60 the near facades that are in
            //              shadow stop being mass and become holes — the whole left half of
            //              s42_f18000 goes to flat black. 0.80 keeps them as dark blue-grey
            //              slabs (a typical shadow cell prints v 26-36 instead of 21) with the
            //              fade intact, since its working lum range 20-60 is nowhere near the
            //              shoulder, and the 16-frame muddy band still comes in under target at
            //              28.6%. THE INVARIANT is not "gain below SHOULDER" but "the swatch's
            //              WORKING lum range times its gain stays below SHOULDER" — that is what
            //              2.00 and 2.60 broke, from lum 79 and 61 up respectively
    0.41,   // 12 stone   — STRUCTURE, ceiling 122, and it is fitted AGAINST slate rather than in
            //              isolation: the two are the same job in two temperatures, so the pair
            //              has to read as one tier. slate prints 114 at gain 0.60 and stone prints
            //              122 at 0.41, and the whole of that eight-point gap plus the whole of
            //              the 0.19 gain gap is pigment — stone tops out at 170 against slate's
            //              138. Rejected 0.60, which would have matched slate's gain and printed
            //              141 — ten under white and 27 over slate. A neutral grey sitting that
            //              close to white is the wash of mid-tone the slate entry above spends a
            //              paragraph removing, and stone will be the most numerous swatch on the
            //              Moon, where a wash is the one thing an airless frame cannot carry
    0.44,   // 13 timber  — STRUCTURE, ceiling 111, and deliberately the dimmest of the surface
            //              tier bar moss. A weathered board at night is lit by a lamp forty feet
            //              away and is not competing with the lamp; it sits three points under
            //              slate, which is the right order for a warm swatch against a cold one at
            //              the same distance from the light. Rejected 0.52 (ceiling 118, above
            //              slate): timber will carry entire frontier facades, so it is a
            //              coverage swatch and takes a coverage swatch's ceiling. Its working
            //              lum range times 0.44 stays under SHOULDER right up to lum 255, so the
            //              depth fade survives across the whole of it — the fault the slate entry
            //              two tiers up documents at 2.00
    0.30,   // 14 sand    — STRUCTURE, ceiling 138, and it takes WHITE'S OWN GAIN. That is the
            //              cleanest fact in the extension: sand and white are the same job (the
            //              thing the light lands on) in two worlds, so they get the same number
            //              and the 13-point gap between their ceilings is entirely pigment, 216
            //              against 236. It also means sand inherits white's argument — specular
            //              belongs to `pure`, and the desert's white is not a light source.
            //              Rejected 0.40 (ceiling 153), which is two points OVER white: a dirt
            //              road that outprints the render on the wall beside it makes the ground
            //              the brightest broad surface in a night frame, which is the exact fault
            //              white was brought down from 1.15 to fix
    0.80,   // 15 jade    — NARROW ACCENT, ceiling 134, under both pillars. The gain is the highest
            //              of the eight and that is pigment, not licence: jade's max channel is
            //              148, so it cannot print above 148 at ANY gain, and 0.80 buys 134 of the
            //              available 148. Same shape of argument as `shadow` two lines up — a dark
            //              ink needs a large multiplier to reach a modest ceiling, and the ceiling
            //              is what the ladder rule is about. SHOULDER bites from lum 198 up, which
            //              is above anything tilework or a livery panel gets written at
    0.20,   // 16 rose    — THE NARROWEST THING IN THE TABLE, ceiling 131, and the lowest gain in
            //              either ladder — under violet's 0.34, which was the previous floor and
            //              was set for the same reason. The README's rule is "no magenta ever" and
            //              rose is hue 337 with a max channel of 238, so this entry is a bound and
            //              not a taste. Rejected 0.42, which prints 173 — over the v=170 hot line,
            //              six points under the first pillar, and a pink cell that clears the hot
            //              line takes this build's bloom with it, which is precisely the failure
            //              that walked violet off magenta. Rejected 0.34, violet's own gain, at
            //              160: that is over violet AND over gold, which would make the pink tube
            //              the brightest of the three signage swatches — precisely backwards.
            //              The second thing 0.20 buys is worth more than the ceiling — the KNEE
            //              bites on lum*gain/255, so at 0.20 it crushes every rose cell under
            //              lum 96 to black (at 0.42 it would crush
            //              only under 46). Rose can therefore exist ONLY where something wrote it
            //              near full scale, which is the definition of a small signage cell, and
            //              "small" stops being a note in a comment and becomes arithmetic
    0.32,   // 17 gold    — NARROW ACCENT, ceiling 157, the brightest of the eight and still 22
            //              points under the lower pillar. It shares warm's gain exactly, which is
            //              the relationship to want: gilding and interior spill are both warm
            //              metal-and-glass light at the same remove, and the 10-point ceiling gap
            //              is gold's slightly darker pigment. Rejected 0.46 (ceiling 180, ONE
            //              point over amber): a brass sign frame that outprints the sodium lamp
            //              lighting it is the ladder inverted again, on a swatch invented long
            //              after the paragraph that forbids it was written. 0.40 prints 170 and
            //              lands exactly on the hot line, which is the wrong place to sit for a
            //              swatch that will be painted as thin frames — a hot thin feature is the
            //              photosensitivity failure, not just a ladder one
    0.46,   // 18 moss    — STRUCTURE, ceiling 94, and it is the one entry that misses the 110-155
            //              band the other four surfaces hold, on purpose and after trying. moss
            //              tops out at 126, so a ceiling of 110 needs gain 0.69 — and 0.69 is the
            //              trap, because the DAY table's weaker gamma (0.62 against 0.33) means a
            //              swatch needs roughly 1.3x its night gain merely to hold its ceiling
            //              level. At 0.69 the day entry would have to be 0.85 to stand still,
            //              which is outside the 0.60-0.75 band a daylight surface belongs in, and
            //              the swatch would print DARKER at noon than at midnight. 94 is also the
            //              honest reading: a hedge at night is darker than the concrete beside it,
            //              and moss is 20 points under slate
    0.56,   // 19 indigo  — STRUCTURE, ceiling 115, which is slate's 114 to within a unit and is
            //              meant to be. indigo is the shade swatch for a world with a sky in it
            //              and slate is the far-haze swatch for the same world; they are two
            //              readings of the same cold structure and they print at the same height,
            //              so a wall that changes from one to the other across a shadow edge
            //              changes HUE and not brightness. Rejected 0.70 (ceiling 124): night
            //              glass that outprints the concrete around it reads as a lit window,
            //              which is azure's job and comes with azure's gain
    0.28    // 20 blossom — STRUCTURE, and it takes a shade UNDER white's own gain for the reason
            //              sand takes exactly white's: this is the brightest pigment in the table
            //              (max channel 240, above white's 236), so an equal gain would make a
            //              blossom mass the brightest broad surface in a night frame — the exact
            //              fault white itself was brought down from 1.15 to fix. At 0.28 it lands
            //              between sand and white, which is where a pale petal seen by lamplight
            //              belongs: brighter than dust, dimmer than render.
            //              Rejected 0.20, rose's own bound: that gain exists to CRUSH, and its
            //              knee takes every cell under lum 96 to black — correct for a small
            //              signage cell written near full scale, and it would delete two thirds of
            //              a canopy. The bound is right for the tube and has nothing to say here
  ];
  /* GAMMA and KNEE are held at the values the previous round fitted, and that is a measurement
   * rather than an omission: re-swept over the 128 frames with the new EXPOSURE in place, GAMMA
   * 0.24 puts the hot tail at 7.12% (target 3.5-5) and 0.40 at 2.36%, so 0.33 is the only step on
   * the grid that lands in band. GAMMA and KNEE are also the only two knobs that move black% at
   * all — EXPOSURE cannot, because black is pinned by cells the curve never reaches — and every
   * setting that pulls black(v<9) down to the 40-55 band pushes the muddy band past 30% in the
   * same move (KNEE 0.065 -> black 55.0 / muddy 30.6; 0.058 -> 53.4 / 32.3). The two targets are
   * not jointly satisfiable on this tree and muddy is the one that describes what the picture
   * looks like, so muddy wins and black is reported honestly instead of being fitted to. */
  var GAMMA = 0.33;        // the lift; roughly the stop the frame was missing
  /* The knee bites on x = lum*gain/255, so the lum it crushes below is gain-dependent and there
   * is no single number to quote: at 0.075 it is lum 32 for slate (gain 0.60), lum 24 for shadow,
   * lum 19 for azure and lum 38 for amber. That is the right way round — the crush lands hardest
   * on the two swatches that fill the frame and never touches a bright pillar cell. Raised from
   * 0.055 because at the old value the crush was inactive where it mattered: with slate at gain
   * 2.00 a cell had to be under lum 7 to reach the knee at all, so the stage that says it crushes
   * the bottom was instead lifting 25 percentage points of near-invisible dither into the mid
   * band. Re-measured over the 128-frame sweep at the current weights, 0.055 -> 0.075 moves the
   * muddy v=9-119 band 32.3% -> 28.4% and costs zero hot cells. It is deliberately not 0.10: at
   * 0.10 the sweep also extinguishes floor and element cells, i.e. it starts eating the road
   * texture and the ambient systems rather than the haze. At 0.075, 99.7% of what goes dark is
   * slate and shadow. */
  var KNEE = 0.075;
  /* Above this the top rolls off instead of clipping — see the LUT below. IT IS A GUARD RAIL AND
   * NOT A WORKING CONTROL, and that is measured, not assumed: swept 0.45 -> 0.99 over the 128
   * frames with the current table it moves every reported statistic by at most 0.2 of a point,
   * because only azure's gain reaches it at all and only from lum 168 up. It earns its place by
   * bounding what a FUTURE gain can do — the previous table had slate at 2.00 and shadow at 2.60,
   * where the shoulder was live from lum 79 and 61 up and silently cancelled their depth fade —
   * so do not read its inertness today as permission to delete it. It also has a floor: below
   * about 0.50 it stops being a rail and starts eating the ladder's own top, taking azure from
   * 220 to 214 and pure from 234 to 228 at 0.45, which closes the gap the pillars need over the
   * accent tier. Above 0.62 it does nothing but widen azure's ceiling (232 at 0.99). */
  var SHOULDER = 0.62;
  var DBUCKETS = 8;        // depth quantisation for the fade-out of the lift
  var FOG_START = 12.0, FOG_END = 125.0;   // must track CC.Surf's ramp
  /* At or past this depth a cell is BACKDROP, not far geometry, and is printed at the near end of
   * the curve. FOG_END is the exact boundary and not a guess: the raycaster breaks its march at
   * FOG_END so no facade can carry a larger dist, a floor row that projects past it comes back
   * from Surf.fog at lum 0 and is skipped below, and every object in elements/sky.js is deliberately
   * given a distance beyond it so that it self-occludes against the world pass. */
  var SKY_D = FOG_END;
  /* THE SOURCE SET, written down ONCE. ladder() below puts these on the squared-sun curve, and the
   * underpainting's emitter set EM is built from this same list plus the accent lamps, because the
   * two were hand-copied literals for one pass and a list kept in two places is two lists. Being
   * in SRC is a statement about the LADDER (holds its gain through dusk) and moves the glyph layer;
   * being in EM only is a statement about the WASH (caps its panel, spills on its neighbours) and
   * moves nothing but f.under. Do not promote a swatch from one to the other to get the second. */
  var SRC = [0, 1, 8, 9, 15, 16, 17], SRCF = new Uint8Array(PALETTE.length);
  for (var si = 0; si < SRC.length; si++) SRCF[SRC[si]] = 1;

  /* ---- THE DAY LADDER ---------------------------------------------------------------------------
   * The table above is fitted to a NIGHT frame and says so at length: LIGHT OUTRANKS STRUCTURE, the
   * two pillars own the top of the lit range, white is 0.30 because "white is the thing the light
   * lands on" and slate is 0.60 because it is unlit concrete. Every one of those sentences is
   * false at noon, and the inversion is total rather than a scale:
   *
   *   THE PILLARS GO OFF.   Sodium and screenlight are what a city has INSTEAD of daylight. At noon
   *                         a sodium lamp is a grey tube and a screen is a dark rectangle, so amber
   *                         and azure drop to the bottom of the ladder — azure hardest, from 1.00
   *                         to 0.30, because it is the highest gain in the night table and a lit
   *                         window painted at that gain under a bright sky is the one cell that
   *                         gives away that nothing has really changed.
   *   STRUCTURE OUTRANKS LIGHT. White is render, board, bone and dust with the sun on it, and slate
   *                         is concrete and shadowed rock; between them they are most of a daylight
   *                         frame's area, so they take the top of the ladder — white 0.30 -> 0.92,
   *                         slate 0.60 -> 0.78.
   *   SHADOW STOPS BEING A HOLE. At night `shadow` is a swatch the print deletes on purpose. By day
   *                         a shadow is filled by the whole bright sky above it, so it lifts from
   *                         0.30 to 0.46 — which is what stops a daylight frame reading as a lit
   *                         object cut out of black paper.
   *   ICE AND PURE ARE THE SKY AND THE SPECULAR. Ice carries a daylight sky, which is the largest
   *                         bright surface in either atmospheric world, so it goes 0.36 -> 0.66.
   *
   * GAMMA AND KNEE MOVE WITH IT. The night curve exists to lift a frame that is 55% black and crush
   * its dither back down; a daylight frame has no dither to crush and no hole to lift, so the day
   * values are a much weaker lift (0.33 -> 0.62) and a much smaller crush (0.075 -> 0.030). The
   * muddy band that the night targets fight to keep under 30% is where a daylight picture LIVES —
   * a lit wall, dust, a blue sky are all mid-tones — so by day the census that matters is the hot
   * tail, not the muddy one, and tools/metrics.py's targets describe night and only night. */
  var EXPOSURE_DAY = [
    /* 0.42 and 0.52, not 0.30 and 0.30, and the correction was forced by a measurement rather than
     * by taste. At 0.30 the pillars' PRINTED CEILINGS fall to about 150 and 165 — both under the
     * 170 the census counts as a highlight — so from the moment the blend started, no amber or
     * azure cell in the frame could be hot however brightly it was written. At the dusk stop the
     * city had 3061 pillar cells in the frame, exactly none of them hot, against 1477 of 3403 at
     * night, and the max printed value was 165. A dusk with the neon lit and nothing in the frame
     * allowed to be bright is not a picture.
     *
     * The physical reading is also better at these values. A sodium lamp at noon is a grey tube,
     * which is what 0.42 says relative to white's 0.92; a large LED sign at noon is perfectly
     * visible and merely not dazzling, which is what 0.52 says. The swatch that carries a DAYLIGHT
     * sky is ice, not azure, so raising azure here costs the sky nothing. */
    0.42,   //  0 amber   — a sodium lamp in daylight: still there, no longer the brightest thing
    0.52,   //  1 azure   — a big screen in daylight: readable, and not a highlight
    0.46,   //  2 ember   — rust, brick, red rock: a real daylight surface, and it keeps its place
    0.70,   //  3 spring  — foliage, and by day there is enough of it to matter
    0.26,   //  4 violet  — still the rarest thing in the table, and daylight has no use for it
    0.92,   //  5 white   — THE daylight swatch: render, planed board, bone, dust, cloud
    0.50,   //  6 red     — paint and hazard, unchanged in kind
    0.78,   //  7 slate   — concrete and shadowed rock, and the second largest area by day
    0.62,   //  8 warm    — sunlit timber and skin; it stops being "interior spill" at noon
    0.66,   //  9 ice     — the daylight sky, which is the largest bright surface either world has
    0.85,   // 10 pure    — specular, and specular is what a sun makes
    0.46,   // 11 shadow  — filled by the sky rather than empty; see the note above
    /* THE EIGHT, and the thing to understand before reading them is that a DAY ceiling and a NIGHT
     * ceiling are not on the same scale even though they are computed the same way. GAMMA_DAY is a
     * far weaker lift (0.62 against 0.33), so a swatch needs roughly 1.3x its night gain simply to
     * print at the same height — slate does exactly that, 0.60 -> 0.78 for 114 -> 115. A gain that
     * merely goes UP therefore says nothing; what says something is where the gain sits in the
     * table's order, and the daylight frame gets its actual brightness from the lums the surfaces
     * write, not from these numbers. That is why stone at 0.82 is "top of the structure tier" on a
     * ceiling of 145: it is above slate and the light is above both. Measured ceilings at mix 1:
     * sand 190, stone 145, gold 129, timber 120, jade 104, indigo 104, moss 102, rose 79. */
    0.82,   // 12 stone   — top of the structure tier with white and sand, ceiling 145. A touch
            //              above slate's 0.78 and not level with it, because stone is genuinely
            //              neutral where slate is deliberately blue, and by day the neutral read
            //              is the correct one for concrete: at noon a wall is lit by the whole
            //              hemisphere, so the blue cast that makes slate right at night is the
            //              thing daylight takes away. Rejected 0.92 (white's gain, ceiling 151),
            //              which is white's own ceiling to within six points and would leave
            //              nothing between rendered wall and raw concrete
    0.72,   // 13 timber  — a real daylight surface, ceiling 120, and the biggest ladder move of
            //              the eight: 0.44 -> 0.72, from the bottom of the night surface tier to
            //              mid-table. That is sunlit board, and the ceiling barely moving (111 ->
            //              120) while the gain moves 1.6x is the day gamma being paid for, not a
            //              failed fit. Rejected 0.60 (ceiling 108), which is BELOW its own night
            //              ceiling — a plank cannot be dimmer at noon than under a street lamp
    0.90,   // 14 sand    — sunlit dust, ceiling 190, and it sits one step under white exactly as
            //              the night table has it: same job, and white keeps the top because it is
            //              render and cloud and bone rather than the ground. Rejected 0.92, which
            //              is white's gain and prints 191 — one point apart is not a ladder, it is
            //              two names for one swatch. NOTE for whoever paints with it: at 0.90 the
            //              SHOULDER is live from lum 176 up, so sand's depth fade flattens across
            //              the top fifth of its range. That is white's regime too (0.92, live from
            //              172) and is shipped, but it is the fault the slate entry documents and
            //              a sunlit road written at lum 220 is exactly where it would show
    0.58,   // 15 jade    — signage, and it DROPS, 0.80 -> 0.58 for 134 -> 104. A teal blade sign
            //              at noon is readable and is not a highlight, which is the whole shape of
            //              the day table's treatment of light. It keeps more of its night gain
            //              than azure does (0.52 of 1.00) because jade is half surface — tilework
            //              and oxidised copper are lit by the sun, not powered by it — and a
            //              swatch that is only sometimes a source should not go out entirely.
            //              Rejected holding 0.80 (ceiling 124), which leaves a blade sign printing
            //              level with amber's day ceiling — a lit sign matching a sunlit lamp
            //              housing is the night ladder surviving into a daylight frame
    0.18,   // 16 rose    — signage, and the lowest number in EITHER table, ceiling 79. Below
            //              violet's 0.26 for the same reason it is below violet at night. A pink
            //              sign at noon is a faded pink sign: the sun is broadband and the tube is
            //              not, so the one hour rose has least licence is the brightest one.
            //              Rejected 0.20 (ceiling 84), which is not a drop at all — the brief for
            //              this swatch is that it drops by day the way a pillar does, and 0.20 to
            //              0.20 with a weaker gamma under it is a swatch standing still
    0.38,   // 17 gold    — signage and warm metal, ceiling 129, a step under amber's day ceiling
            //              of 133. That order is deliberate and it is the right way round: at noon
            //              both are metal and neither is a light, and a gilded frame reflects a
            //              shade less than a sodium tube's own envelope does. Rejected 0.62
            //              (ceiling 176), which is warm's day gain and would put brass above red,
            //              spring, stone and BOTH pillars at noon — sixth in a table of twenty,
            //              for a swatch that exists to edge a sign
    0.74,   // 18 moss    — a real daylight surface, ceiling 102, and it finally passes its own
            //              night ceiling (94) rather than falling under it — see the night entry
            //              for the whole of why this swatch is fitted from the day side backwards.
            //              Sage and canvas in sun. Rejected 0.60 (ceiling 91), below night again
    0.62,   // 19 indigo  — shade with the sky in it, ceiling 104, and MID is the entire brief: it
            //              is the swatch for the part of a daylight frame that is neither lit nor
            //              black, which is what stops a noon picture reading as a lit object cut
            //              out of paper — the same job the shadow entry above describes, one tier
            //              up and with an actual sky in it. Rejected 0.78 (slate's gain, ceiling
            //              118), which puts shade level with the sunlit concrete casting it
    0.86    // 20 blossom — sunlit blossom, and it must be able to cross the hot line, because the
            //              crown is the only day-hot surface EDO owns and the census tail depends
            //              on it. A step under white's 0.92 and a step over sand's 0.90 in effect,
            //              since the pigment is brighter than both. Rejected white's own 0.92: a
            //              petal is not render and should not print level with it
  ];
  var GAMMA_DAY = 0.62, KNEE_DAY = 0.030;

  /* ---- how much of the day table is mixed in ------------------------------------------------------
   * Quantised, and that is the whole implementation trick. The LUT is 40 KB of pow() and exp() and
   * the file has always said it is "built once at load, never allocated again"; rebuilding it every
   * frame would put 40960 transcendental calls on the frame budget — it was 24 KB and 24576 while
   * the palette had twelve entries, and the eight added to the end cost a third more. Nothing else
   * in the cost model moves: the table is still rebuilt on the same schedule, and the per-cell read
   * in tone() is one index into it however wide it is. Rebuilding it when a QUANTISED
   * mix changes puts them on one frame in every four hundred — the clock runs a 420 s cycle and
   * there are 32 steps across it, so the rebuild happens about once every thirteen seconds, costs
   * about a millisecond, and lands inside a 16 ms budget with room to spare.
   *
   * 32 steps and not 8: the mix moves fastest through dawn and dusk, which is exactly where the eye
   * is watching the light change, and at 8 steps the ladder visibly clunks between two frames. */
  var DAY_STEPS = 32;
  var dayMix = 0, daySun = 0, dayStep = -1;

  /* ---- THE BLEND IS NOT THE SAME SHAPE FOR EVERY SWATCH -------------------------------------
   * Surfaces gain their daylight EARLY and sources lose theirs LATE, and blending both linearly
   * against the same number is what made the transitional hours the flattest pictures in the build.
   *
   * The physics is ordinary: a wall starts being lit by the sky as soon as there is any sky, so
   * white and slate should climb from the first light of dawn. A neon sign, a sodium lamp or a lit
   * window, on the other hand, is still the brightest thing in the frame right through the golden
   * hour and only stops competing once the sun is properly up — anyone who has seen a lit shopfront
   * at sunset knows it reads. Under a linear blend the two pillars had already given up half their
   * gain at the dusk stop, and the city printed 0.68% of its cells hot there against 8.02% at
   * night and 3.20% at noon: the one hour with both neon AND a bright sky in it was the dimmest
   * frame of the three.
   *
   * Squaring the mix for the SOURCE swatches holds them near their night gains until the mix
   * passes about 0.6 and then drops them quickly, which is the shape the eye expects and the shape
   * that keeps a lit sign lit through dusk. */
  function ladder(c, mix, sunMix) {
    /* SOURCES BLEND ON THE SUN, SURFACES ON THE SKY, and they are two different numbers because
     * they answer two different questions. "Is this wall lit?" is answered by the sky, which is
     * bright through the whole of twilight. "Has this lamp stopped being the brightest thing in
     * the frame?" is answered by the SUN, which is down for all of it — and a sodium lamp at dusk
     * has emphatically not stopped, which is the entire look of the hour.
     *
     * Blending both on the sky cost the city its dusk in a way no amount of tuning elsewhere could
     * reach: amber's gain had already fallen from 0.50 to 0.41 by the golden hour, which puts its
     * printed ceiling UNDER the 170 the census counts as a highlight, so no amber cell in the frame
     * could be hot however bright it was written. The measurement said 0.38% of cells hot at dusk
     * against 8.02% at night. Squared on top, because even direct sun takes a while to beat a neon
     * sign at close range.
     *
     * THE TEST FOR MEMBERSHIP IS "DOES IT EMIT", not "is it bright" and not "is it an accent". The
     * three swatches added here are the signage half of the extension — jade is transit livery and
     * planting light, rose is a tube, gold is the lamp housing and the lit frame around one — and
     * they are the same physical object as amber and azure at a different hue, so they hold their
     * gain through dusk on the same curve for the same reason. The other five are SURFACES and
     * blend on the sky: stone, timber, sand, moss and indigo are concrete, board, dust, planting
     * and shade, and every one of them starts being lit by the sky at first light, hours before
     * there is a sun to lift it. Put a surface on the sun curve and it stays at its night gain
     * through the whole of dawn — the wall goes bright only after the sky already has, which is
     * the dusk fault above running backwards. */
    var m = SRCF[c] ? sunMix * sunMix : mix;   // amber azure warm ice + jade rose gold: SRC below
    return EXPOSURE[c] + (EXPOSURE_DAY[c] - EXPOSURE[c]) * m;
  }

  // LUT[(bucket*PALETTE.length + colour)*256 + lum] -> printed lum. 40 KB, rebuilt only when the
  // day step moves. The stride was written out as a literal 12 and is now read off the palette,
  // because the palette grew and a stride that disagrees with it does not fail — it silently prints
  // every swatch through some other swatch's curve.
  var LUT = new Uint8Array(DBUCKETS * PALETTE.length * 256);
  function buildLUT(mix, sunMix) {
    var np = PALETTE.length, t = LUT;
    var GM = GAMMA + (GAMMA_DAY - GAMMA) * mix;
    var KN = KNEE + (KNEE_DAY - KNEE) * mix;
    for (var b = 0; b < DBUCKETS; b++) {
      // bucket centre as a 0..1 depth fraction; the lift is retired linearly across it
      var df = (b + 0.5) / DBUCKETS;
      var gm = GM + (1 - GM) * df;
      for (var c = 0; c < np; c++) {
        var gain = ladder(c, mix, sunMix);
        for (var l = 0; l < 256; l++) {
          var x = l * gain / 255;
          /* A hard clamp here was quietly cancelling the whole point of EXPOSURE: a swatch
           * printed at 2.2 saturated everything over lum 116 to flat 255, so raising the gain
           * further bought no extra energy and only destroyed the modelling inside the sign.
           * The shoulder is an exponential rolloff that never reaches 1, so a swatch can be
           * pushed hard and still keep the difference between its bright and its brightest. */
          if (x > SHOULDER) x = SHOULDER + (1 - SHOULDER) * (1 - Math.exp(-(x - SHOULDER) / (1 - SHOULDER)));
          var k = x / KN; if (k > 1) k = 1;
          var y = Math.pow(x, gm) * (k * k * (3 - 2 * k));
          var v = (y * 255 + 0.5) | 0;
          t[(b * np + c) * 256 + l] = v > 255 ? 255 : v;
        }
      }
    }
  }
  buildLUT(0, 0);
  dayStep = 0;

  /* Called once per frame from Compose.post, before tone(). `mix` is the day/night blend the
   * daylight director publishes; everything else here is the quantiser. */
  function setDayMix(mix, sunMix) {
    if (!(mix >= 0)) mix = 0; else if (mix > 1) mix = 1;
    if (!(sunMix >= 0)) sunMix = 0; else if (sunMix > 1) sunMix = 1;
    /* Quantised on the PAIR, packed into one integer, so the table is still rebuilt only when the
     * light has actually moved a step rather than once per frame. */
    var step = Math.round(mix * DAY_STEPS) * (DAY_STEPS + 1) + Math.round(sunMix * DAY_STEPS);
    if (step === dayStep) return;
    dayStep = step;
    dayMix = Math.round(mix * DAY_STEPS) / DAY_STEPS;
    daySun = Math.round(sunMix * DAY_STEPS) / DAY_STEPS;
    buildLUT(dayMix, daySun);
  }

  var DSCALE = DBUCKETS / (FOG_END - FOG_START);

  function tone(f) {
    var n = f.n, lum = f.lum, col = f.col, dist = f.dist, ch = f.ch, np = PALETTE.length;
    for (var i = 0; i < n; i++) {
      var l = lum[i];
      if (l === 0 || ch[i] === 0) continue;
      var d = dist[i], b;
      // Sky carries Infinity and is not "far" in the fog sense — it is the backdrop, and it is
      // printed at the near end of the curve so the slot between the rooftops keeps its stars.
      //
      // This test has to come FIRST, and for two years of nobody reading it the comment above was
      // simply false: Infinity > FOG_START is true and Infinity < FOG_END is false, so every sky
      // cell fell through to the last bucket — the one place the gamma lift is fully retired —
      // and the backdrop was printed at the DARKEST setting on the curve rather than the
      // brightest. The slot between the rooftops had no stars because the print had taken them.
      // SKY_D also catches the sky elements (blimps, moon, aircraft), which carry a large finite
      // distance rather than Infinity so that they self-occlude against the world pass.
      if (d >= SKY_D) b = 0;
      else if (!(d > FOG_START)) b = 0;
      else if (!(d < FOG_END)) b = DBUCKETS - 1;
      else { b = ((d - FOG_START) * DSCALE) | 0; if (b > DBUCKETS - 1) b = DBUCKETS - 1; }
      lum[i] = LUT[((b * np + (col[i] % np)) << 8) + l];
    }
  }

  /* The frame's last stop before it is drawn. main.js and tools/headless.cjs both call
   * CC.Compose.post, which is precisely why the print lives behind that name — the offline
   * reference frame and the browser must be the same picture or verification means nothing.
   * A later src/compose.js taking this slot over MUST call CC.tone itself. */
  /* ---- the per-frame print hook ------------------------------------------------------------------
   * main.js and tools/headless.cjs have both always called this as `post(frame, cam, t)` while the
   * function took only `f` — the two extra arguments have been arriving and being dropped since the
   * day it was written. They are what the daylight cycle needs: the print ladder has to know what
   * time it is, and this is the one place in the pipeline that runs once per frame with the whole
   * frame in hand and nothing else to do.
   *
   * The DIRECTION it reads is `sky` rather than `sun`, and the difference matters at both ends of
   * the day. `sun` is direct light, which is zero for the whole of twilight — and twilight is not a
   * night frame: the sky is still the brightest thing in the world and the print has to be part way
   * up the day ladder to render it. `sky` is exactly that quantity.
   *
   * BOTH are passed, because they answer different questions and ladder() sorts them: a SURFACE
   * gains its daylight from the sky and a SOURCE loses its advantage only to the sun. See the note
   * on `sky` in daylight.js for why that parameter carries a misleading name on an airless world
   * and why it is still the right input here. */
  /* ---- THE UNDERPAINTING ------------------------------------------------------------------------
   * One RGB value per CELL, laid under the glyphs on the character grid and added to them. It exists
   * because of a number nobody had looked at: a glyph inks at most ~40% of its cell in this font and
   * 21% on average, and about half the cells are blank, so a wall the painters lit at full lum still
   * reached the glass at a fifth of its value. The picture had ink and no TONE — no large shapes, no
   * sky, no depth — and every resolution increase only made the ink finer. This field is the tone,
   * and it is five terms, each one a thing a painter does with a wash before the line work goes on:
   *
   *   MASS      the cell's own colour at a fraction of its printed lum, so a lit wall is a lit PANEL
   *   SKY       a zenith-to-horizon gradient per world and hour, behind every open-sky cell
   *   HAZE      aerial perspective: far cells walk toward 0.8 x the horizon colour with depth
   *   RIM       where a roofline meets the sky the sky wraps the edge, which is what a silhouette is
   *   SPILL     the emitters' light on the cells round them, a box in REFERENCE cells (see below)
   *
   * It is drawn NEAREST, one flat block per cell, and never fed to the bloom. Both are measured
   * decisions rather than taste: a bilinear field smeared the cyber street into a violet haze, and a
   * bloomed one greyed every black between the lit cells, which is the negative space the night
   * frame is built out of.
   *
   * WHAT IT NEVER TOUCHES is ch/col/lum. The glyph layer is byte-identical with it on or off, so
   * every census, fixture and flicker probe fitted to that layer still reads the frame it was
   * fitted to, and CC.Compose.UNDER = 0 is a kill switch rather than a setting: nothing is computed,
   * nothing is written, and the frame data and glyph layer are today's to the byte (the rest of the
   * HD print — pixel pass, screen-sized bloom, cell band — is not this switch's to undo; CONTRACT
   * says exactly what it restores). Between 0 and 1 it is the
   * strength, applied once at the end so it scales the whole wash without moving its balance.
   *
   * THE SKY TABLE lives on the painter export as SKY_RGB, not here, because the registry rule says a
   * world is everything its painter file says and nothing core has to know the name of: 18 numbers,
   * zenith then horizon (rgb, rgb) at NIGHT, at NOON and at the DUSK colour the warm term pulls
   * toward. The city's is on CC.Surf, which is the city's painter. A painter with NO table gets no
   * sky at all — that is the Moon, which has a black sky and gets regolith ambient instead. */
  var UK = [0.12, 0.3, 0.13, 0.3], NG = GLYPHS.length, THIN = new Uint8Array(NG), EM = new Uint8Array(PALETTE.length), SH = P.shadow;
  var W0 = null, Z = new Float32Array(9), KS = ['ch', 'col', 'lum', 'kind', 'dist'], sp, tp, tq, AC, SPA = 0, SPB = 0;
  /* Per-frame terms the cell's wash reads, set once at the top of under(): the ambient, the sun on a figure,
   * the sky and wall mass shares, and the haze target's fraction of the horizon colour. */
  var DY = 0, SN = 0, M0 = UK[0], M1 = UK[1], HT = 0.8, FE = FOG_END;
  /* THE BARE SHARES, and the painter's swatch on a blank cell is what selects them (see under). BW
   * and BF are a bare wall's and a bare floor's share of the ambient; the defaults are the hole
   * rule exactly, and a painter overrides them with a BARE = [wall, floor] export beside its
   * SKY_RGB. SL is slate, the other unlit swatch. */
  var BW = 0.1, BF = 0.5, SL = P.slate;
  '.,:;\'"`^~-_=+|/\\'.split('').forEach(function (c) { THIN[GI[c]] = 1; });
  /* EM: the swatches that EMIT — SRC, the ladder's source set, plus the four accents that are lamps
   * or screens (ember, spring, violet, red). Violet is in because the palette says what it is for —
   * "screens and signage only" — and out, it was the one sign that took a surface's 0.30 panel and
   * no spill: the flat-slab case the cap below exists for, in the one hue nobody had tested. Two
   * things key off EM. Only these spill. And their MASS is capped at 0.18 where a surface gets 0.30,
   * because a sign is lit from inside and is already the brightest ink in its neighbourhood: at 0.30
   * a near signboard filled its whole rectangle with one saturated value and printed as a flat slab
   * with the letters lost on it. At 0.18 the panel is there and the letters still lead it. */
  SRC.concat([2, 3, 4, 6]).forEach(function (c) { EM[c] = 1; });
  /* The world pass, snapshotted before any element draws. An element is drawn OVER something, and
   * the field has to know what: a hairline rain streak over a lit wall keeps the wall's panel, a
   * pedestrian over the sky becomes a silhouette. It is also what keeps lightning out of the mass
   * term — the flash is an element's lum, and the wall under it is read from before it struck.
   *
   * STAMPED WITH THE FRAME IT WAS TAKEN FOR, and the stamp is spent: post() clears it after use and
   * clearFrame() clears it on the next frame. Unstamped, a caller that never called world() — a
   * probe that only wants post()'s tone — was handed whatever the snapshot last held: the first
   * time, the finished frame (already toned, so toned twice); every time after, a world from an
   * earlier frame with its "toned" flag still set. Nothing read the field in those callers, which
   * is the only reason it never showed. */
  function world(f) {
    if (!Compose.UNDER) return;
    var j, n = KS.length;
    if (!W0 || W0.n !== f.n) for (W0 = { n: f.n }, j = 0; j < n; j++) W0[KS[j]] = f[KS[j]].slice();
    else for (j = 0; j < n; j++) W0[KS[j]].set(f[KS[j]]);
    W0.t = 0; W0.f = f;
  }
  /* One cell's wash into q: mass, then either the row's sky (backdrop) or ambient plus haze (a thing
   * in the air). FLOORS ARE GATED ON INK: the road is drawn in commas and full stops, and a mass
   * behind a comma is a grey brick — the west street printed as cobbles nobody laid. A floor cell
   * earns a mass only when its glyph is not one of the hairlines in THIN — when the ink is already a
   * mass ('#', '8', 'o') the panel behind it reads as the same stone, not as a brick round a comma.
   *
   * THE AMBIENT IS GATED ON INK TOO, and that is what gives the day its blacks back. It was a flat
   * share of the horizon colour laid on every world cell, lit or not, and in daylight that is every
   * cell in the frame: cyber, west and Edo printed EXACTLY 0.0% black at every hour between dawn and
   * dusk, doorways and window holes came out brown-grey, and the dusk street was one sepia veil. A
   * blank WALL cell is a hole the painter left on purpose — a doorway, a window, a gap — so it takes
   * a tenth of the ambient (a quarter left cyber noon at 3.9% black; a tenth gives 18.7%, against
   * 54% with the field off). A blank FLOOR cell is not a hole, it is ground the painter left bare,
   * and at a tenth the Edo street at noon printed as night tarmac, so it takes half; an inked
   * one takes it in proportion to its lum up to 96, so a dim mullion is a dim panel and a lit one a
   * lit panel — and since lum carries the painter's texture and depth fade, the wash carries them
   * too. The floor's share also walks from 0.6 at the eye to 1.0 at 60 m (or the fog's end if it is
   * nearer), on the TRUE distance rather than the haze ramp (which is flat zero inside fogStart, and
   * on the Moon that is the whole near plain): the road nearest the eye is in the canyon's shadow,
   * and before this a blank Edo road was one value over a third of the frame.
   *
   * AND BLANKNESS ALONE DOES NOT MAKE A HOLE; THE PAINTER'S SWATCH SAYS WHICH IT IS. Every painter
   * writes a blank in `shadow`, and in the city and the frontier a blank wall cell genuinely is a
   * doorway or a window, which is what the tenth was fitted on. Edo's is not. Its header says
   * nothing there goes to black but the shadow under an eave, and its walls and road thin their
   * glyphs by the light — `cov`, cubed — so most of its blank cells are lit timber, plaster and
   * earth the dither left without a glyph. Read as holes, its noon facades printed as black
   * perforated camouflage (29.6% of wall cells pure black at seed 7, against the frontier's 4.9%),
   * whole kura as solid black blocks under a blue sky, and its road at 0.5 x 0.2 of the horizon
   * came out DARKER at noon than at dusk (bottom 40% luma 18.4 against 21.4) with the noon crowd
   * at 1.07:1 against it — invisible. So a painter that means "surface, no glyph" writes the blank
   * in the surface's own swatch, and a blank in `shadow` or `slate` is still a hole. That swatch
   * prints nothing — ch 0 is never drawn — so the glyph layer is the same picture; and a painter
   * that never writes one, which today is every painter but Edo's, gets the old rule to the byte,
   * BARE export or not. Elements keep the tenth whatever their swatch. A FIGURE (kd 3)
   * additionally takes 0.3 of the horizon by the direct sun, because at noon a pedestrian is a lit
   * form and not a hole in the street; at night that term is zero.
   *
   * HAZE IS QUADRATIC in the depth ramp, a^2 rather than an ease-out: air accumulates. On the city's
   * ramp the ease-out had already laid 37% of the horizon colour over a wall forty metres off, and in
   * the cyber canyon that is most of the frame — night went from black-with-light-in-it to blue-grey.
   * a^2 lays 6% there and still reaches the full horizon at the end of the ramp. Its TARGET is HT of
   * the horizon: 0.8 by day, 0.5 at night, because at night the horizon colour is the glow the signs
   * put in the air low down, and a far unlit tower walked 80% of the way to it printed as a crisp
   * periwinkle panel in the middle of the cyber street. */
  /* THE CELL'S WASH IS WRITTEN OUT IN under() ITSELF, twice (the world under the cell, then the
   * element over it), and not as the fld() helper it used to be. The helper wrote three numbers
   * into a scratch array per call and read the palette as an array of arrays; at 320x98 it and the
   * loop round it were a seventh of the whole frame (2.2 ms of 16.6, cyber night, with another
   * 1.1 ms in the two box filters below). Inlined on scalars and a flat palette it is the SAME
   * arithmetic in the SAME order — every expression below is the helper's, term for term, and the
   * fixtures' UNDER lines are byte-identical — so what follows this comment in under() is still the
   * rule set described above, just without the call. Two cells never needed the general form at
   * all: open sky with nothing drawn in front of it is `row sky + its own glyph's mass` (and for a
   * BLANK sky cell that is one value per row, computed once), which is most of the frame on the
   * Moon and a third of it on the frontier. */
  var PF = new Float64Array(PALETTE.length * 3);
  for (var pi = 0; pi < PALETTE.length; pi++) { PF[pi * 3] = PALETTE[pi][0]; PF[pi * 3 + 1] = PALETTE[pi][1]; PF[pi * 3 + 2] = PALETTE[pi][2]; }
  /* Running-sum box passes, O(1) per cell whatever the width. hbox runs along each row with the
   * three interleaved channels carried as three sums in ONE walk (it used to walk each row three
   * times, a channel at a time, at stride 3); vbox runs a whole ROW of column sums at once, so it
   * walks memory in order too — a per-column vertical pass strides a row's width per step and
   * measured a third slower on the whole field at 360 columns — and folds its add, its subtract
   * and its store into one loop over the row rather than three.
   *
   * THE SUMS ARE EXACT, which is why the order they are taken in is free. The input is Float32 (the
   * emitters' sp, or the previous pass's output), every non-zero value is a multiple of 2^-27 under
   * 2^8, and a window holds at most 9 x 9 x 5 x 5 of them, so every partial sum is a multiple of
   * 2^-27 under 2^19: 46 bits, inside a double's 53. Nothing is rounded until the store back to
   * Float32, and that store is per pass exactly as it was. */
  function hbox(a, b, R, C, h) {
    var C3 = C * 3, h3 = h * 3, n0 = (h < C ? h : C) * 3, y, x, i, j, e, s0, s1, s2;
    for (y = 0; y < R; y++) {
      i = y * C3; s0 = 0; s1 = 0; s2 = 0;
      for (j = i, e = i + n0; j < e; j += 3) { s0 += a[j]; s1 += a[j + 1]; s2 += a[j + 2]; }
      for (x = 0; x < C; x++, i += 3) {
        if (x + h < C) { j = i + h3; s0 += a[j]; s1 += a[j + 1]; s2 += a[j + 2]; }
        if (x > h) { j = i - h3 - 3; s0 -= a[j]; s1 -= a[j + 1]; s2 -= a[j + 2]; }
        b[i] = s0; b[i + 1] = s1; b[i + 2] = s2;
      }
    }
  }
  function vbox(a, b, R, C3, h) {
    var ac = AC && AC.length === C3 ? AC.fill(0) : (AC = new Float64Array(C3)), y, x, o, oa, os, s;
    for (y = 0; y < h && y < R; y++) for (o = y * C3, x = 0; x < C3; x++) ac[x] += a[o + x];
    for (y = 0; y < R; y++) {
      o = y * C3; oa = y + h < R ? (y + h) * C3 : -1; os = y > h ? (y - h - 1) * C3 : -1;
      if (oa >= 0 && os >= 0) for (x = 0; x < C3; x++) { s = ac[x] + a[oa + x]; s -= a[os + x]; ac[x] = s; b[o + x] = s; }
      else if (oa >= 0) for (x = 0; x < C3; x++) { s = ac[x] + a[oa + x]; ac[x] = s; b[o + x] = s; }
      else if (os >= 0) for (x = 0; x < C3; x++) { s = ac[x] - a[os + x]; ac[x] = s; b[o + x] = s; }
      else for (x = 0; x < C3; x++) b[o + x] = ac[x];
    }
  }
  function under(f, cam) {
    var n = f.n, C = f.cols, R = f.rows, u = f.under || (f.under = new Uint8ClampedArray(n * 3)), G = +Compose.UNDER;
    if (!W0.t) tone(W0), W0.t = 1;
    if (!sp || sp.length !== n * 3) sp = new Float32Array(n * 3), tp = new Float32Array(n * 3), tq = new Float32Array(n * 3), SPB = 0;
    var Sf = CC.Surf, Wp = CC.SURFACES && CC.World && CC.SURFACES[CC.World.id], S = CC.Daylight && (Wp ? Wp.SKY_RGB : Sf && Sf.SKY_RGB);
    /* DY is the AMBIENT: skylight plus a third of the warm term, which is the low sun's bounce off
     * the ground and the facades — without it a dusk street was a black cut-out under a lit sky
     * (west dusk mean 33) where the eye sees warm shadow with the walls still in it.
     *
     * THE MASS SHARES FALL WITH THE SKY: sky glyphs 0.12 -> 0.04 and surface walls 0.30 -> 0.18 at
     * noon, both the identity at night. The day ladder has already lifted every glyph's lum by day,
     * so a share fitted to the night frame laid a second daylight on top of the first: the cyber
     * facades printed as a quilt of flat grey tiles (a third of the frame in identical runs of twelve
     * cells or more), and in the frontier's noon sky every dash cell sat 17 levels over its blank
     * neighbours, so the 3% of blank cells read as dark squares dotted across the blue. */
    var P = CC.Daylight && CC.Daylight.P, sk = P && S ? P.sky : 0, sun = P && !S ? P.sun : 0, k, x, y, i, o, t, v, j, b;
    DY = P && S ? sk + 0.3 * P.warm : 0; SN = P && S ? P.sun : 0;
    var Bt = Wp ? Wp.BARE : Sf && Sf.BARE;
    BW = Bt ? Bt[0] : 0.1; BF = Bt ? Bt[1] : 0.5;
    M0 = UK[0] * (1 - 0.7 * sk); M1 = UK[1] * (1 - 0.4 * sk); HT = 0.5 + 0.3 * (DY < 1 ? DY : 1);
    /* fogStart may legitimately be 0, so it is tested for presence rather than truth; a ramp that
     * has collapsed (end at or before start, which a weather blend could reach) is a wall of haze
     * at fogStart rather than a division by zero — the clamp on the depth share swallowed the NaN that made
     * before, by accident, and the water branch is the record of what accidents like that cost. */
    var f0 = Sf && Sf.fogStart >= 0 ? Sf.fogStart : FOG_START, fs = (Sf && Sf.fogEnd > 0 ? Sf.fogEnd : FOG_END) - f0, hz = cam && cam.horizon || R * 0.56;
    if (!(fs > 1e-3)) fs = 1e-3;
    FE = f0 + fs < 60 ? f0 + fs : 60;
    /* Zenith/horizon for this hour: night toward noon on the sky term, then toward the dusk pair on
     * the warm term — fully at the horizon and 0.6 at the zenith, because a low sun colours the band
     * it sits in and leaves the top of the sky blue, which is the difference between a golden dusk
     * and an orange lid on the frame. */
    for (k = 0; k < 6; k++) Z[k] = S ? S[k] + (S[k + 6] - S[k]) * P.sky : 0, S && (Z[k] += (S[k + 12] - Z[k]) * P.warm * (k < 3 ? 0.6 : 1));
    var Wk = W0.kind, Wc = W0.col, Wh = W0.ch, Wl = W0.lum, Wd = W0.dist, fk = f.kind, fc = f.col, fh = f.ch, fl = f.lum, fd = f.dist, e0 = -1, e1 = -1;
    /* The emitters' field is cleared over the rows last frame's emitters reached and written only
     * where something emits. It was a store of three zeros on every cell of every frame; the passes
     * below read it only inside the emitting slab, so a row that has never emitted is never read. */
    if (SPB > SPA) sp.fill(0, SPA, SPB), SPB = 0;
    var z3 = Z[3], z4 = Z[4], z5 = Z[5], zh3 = z3 * HT, zh4 = z4 * HT, zh5 = z5 * HT, uk2 = UK[2],
        z6, z7, z8, b0, b1, b2, r0, r1, r2, q0, q1, q2, v0, v1, v2, p0, p1, p2, pc, m, l, am, hi;
    for (y = 0, i = 0, o = 0; y < R; y++) {
      /* this row's sky: sqrt, so the horizon band is narrow and the zenith colour owns most of it */
      for (t = Math.sqrt(Math.max(0, Math.min(1, (hz - y) / hz))), k = 0; k < 3; k++) Z[k + 6] = Z[k + 3] + (Z[k] - Z[k + 3]) * t;
      z6 = Z[6]; z7 = Z[7]; z8 = Z[8];
      /* and what a BLANK open-sky cell of this row prints: the row's sky through the toe, nothing
       * else. One value per row, where it was thirty flops per cell. */
      b0 = z6 * z6 / (z6 + 8) * G; b0 = b0 < 255 ? b0 : 255;
      b1 = z7 * z7 / (z7 + 8) * G; b1 = b1 < 255 ? b1 : 255;
      b2 = z8 * z8 / (z8 + 8) * G; b2 = b2 < 255 ? b2 : 255;
      for (x = 0; x < C; x++, i++, o += 3) {
        var wk = Wk[i], kd = fk[i];
        /* OPEN SKY WITH NOTHING IN FRONT OF IT. No opacity, no rim, no emitter, no cap (hk is zero
         * without a world under the cell) and no regolith term (mf needs a kind): the general form
         * below collapses to `mass + row sky`, toe, and the 255 ceiling. */
        if (wk === 0 && kd === 0) {
          if (Wh[i] === 0 || (l = Wl[i]) === 0) { u[o] = b0; u[o + 1] = b1; u[o + 2] = b2; continue; }
          l = l / 255 * M0; pc = Wc[i] * 3;
          v0 = PF[pc] * l + z6; v0 = v0 * v0 / (v0 + 8) * G; u[o] = v0 < 255 ? v0 : 255;
          v1 = PF[pc + 1] * l + z7; v1 = v1 * v1 / (v1 + 8) * G; u[o + 1] = v1 < 255 ? v1 : 255;
          v2 = PF[pc + 2] * l + z8; v2 = v2 * v2 / (v2 + 8) * G; u[o + 2] = v2 < 255 ? v2 : 255;
          continue;
        }
        var c = fc[i], gc = fh[i], L = gc ? fl[i] : 0, d = fd[i], wd = Wd[i];
        pc = c * 3; p0 = PF[pc]; p1 = PF[pc + 1]; p2 = PF[pc + 2];
        /* An element: dense ink hides the world and hairlines do not, so rain over a wall keeps the
         * wall. Against open sky it IS the sky's silhouette. The visor (HUD, dist < 0.1) is a stencil
         * on the glass and gets nothing of the world — not a wash, not a spill — only its own flat paint.
         *
         * AND AN ELEMENT HIDES THE WALL IN PROPORTION TO WHAT IT PRINTS, full only from lum 24 up.
         * The deliberate occluders — a police cordon's body, a cat, a dark figure — are drawn in the
         * shadow swatch and stay opaque at any lum; everything else that printed NOTHING used to be
         * opaque too, and that is a hologram fogged under the print floor. The holo panel lands
         * cells at lum 5 that tone to 0, so its scan band walked a black hole across the hazed
         * tower behind it: flicker-rate's still-holo check stepped one cell 1.6 -> 29.2 every time
         * the band passed (seed 555, composite, 200x60), 10.8% of full scale against the 10% line,
         * for a panel the glyph layer does not show at all. signage.js has already written down the
         * right rule — a hologram composites as LIGHT and never darkens what it lands on — and a
         * ramp on printed lum is that rule without naming any one element: a thing too dim to see
         * is too dim to stand in front of anything, and a lit figure is still a solid one. */
        /* THE VISOR IS PAINTED FLAT, AND IT IS THE ONE PLACE IN THE FIELD THAT IGNORES THE WORLD. Its
         * plate cells used to take a black wash and its letters whatever the passes below laid on a
         * cell — the rim, the Moon's regolith grey, a neighbour sign's spill — so the help strip read
         * as dim slate '@'s on a blotched slab: ~15 grey levels under every letter on the lit plain,
         * spill of up to 8 levels on 125 of the 1,195 plate cells in cyber night (seed 11), and
         * letters that printed (17,27,38) by day because tone() had darkened them with the city.
         * Now the plate is an even black and every lit pixel of a letter is a solid block of its
         * own swatch, scaled so its brightest channel lands at 200 whatever the hour or world —
         * slate keys at (90,142,200), the white status line brighter at (183,192,200) — times the
         * overlay's own fade (Compose.HUD, set by hud.js each frame it draws), so the panel still
         * warms up and lets go, and times G like every other cell, so a headless --under=0.5 dims
         * the visor with the field instead of leaving it lit at full over a half-strength frame.
         * Nothing reaches it: not the rim, not the floor, not the spill sweep further down, which
         * skips these cells.
         *
         * A LETTER IS TOLD BY ITS DEPTH, not by having a glyph: hud.js prints letters at 0.02 and
         * its plate at 0.03, and optics.js's lens drops land on the plate a hair nearer than it
         * (0.02999) carrying the hue of the letter they bend. Keyed on `gc` alone, one such drop on
         * the frontier (seed 11, cell 37,75) printed a full slate block above the E of MOVE. */
        if (kd === 3 && d < 0.1) {
          t = gc && d < 0.025 ? G * Compose.HUD * 200 / Math.max(p0, p1, p2) : 0;
          u[o] = p0 * t; u[o + 1] = p1 * t; u[o + 2] = p2 * t;
          continue;
        }
        /* THE WORLD UNDER THE CELL, into r: its mass, then the row's sky (a backdrop) or the
         * ambient and the haze (a thing in the air). Read from the snapshot taken before any
         * element drew. */
        var cw = Wc[i], gw = Wh[i], Lw = gw ? Wl[i] : 0;
        pc = cw * 3;
        if (!(wk && wd < SKY_D)) {
          l = Lw / 255 * M0;
          r0 = PF[pc] * l + z6; r1 = PF[pc + 1] * l + z7; r2 = PF[pc + 2] * l + z8;
        } else {
          m = (wd - f0) / fs; m = m > 1 ? 1 : m > 0 ? m : 0;
          l = Lw / 255 * (wk === 2 ? (THIN[gw] ? 0 : uk2) : EM[cw] ? 0.18 : M1);
          hi = cw !== SH && cw !== SL;
          am = ((wk === 2 ? 0.2 * (0.6 + 0.4 * (wd < FE ? wd / FE : 1)) : 0.16) * DY + (wk === 3 ? 0.3 * SN : 0)) *
               (gw ? (Lw < 96 ? Lw / 96 : 1) : wk === 2 ? (hi ? BF : 0.5) : wk === 1 && hi ? BW : 0.1);
          r0 = PF[pc] * l; r0 += z3 * am; r0 += (zh3 - r0) * m * m;
          r1 = PF[pc + 1] * l; r1 += z4 * am; r1 += (zh4 - r1) * m * m;
          r2 = PF[pc + 2] * l; r2 += z5 * am; r2 += (zh5 - r2) * m * m;
        }
        var op = kd === 3 && d < wd ? (c === SH || !wk ? 1 : (THIN[gc] ? 0.25 : 0.75) * (L < 24 ? L / 24 : 1)) : 0;
        /* AND THE ELEMENT OVER IT, into q, the same wash for a figure (kind 3) or — over open sky,
         * where there is no world to stand in — for a backdrop. */
        if (op) {
          if (!(wk && d < SKY_D)) {
            l = L / 255 * M0;
            q0 = p0 * l + z6; q1 = p1 * l + z7; q2 = p2 * l + z8;
          } else {
            m = (d - f0) / fs; m = m > 1 ? 1 : m > 0 ? m : 0;
            l = L / 255 * (EM[c] ? 0.18 : M1);
            am = (0.16 * DY + 0.3 * SN) * (gc ? (L < 96 ? L / 96 : 1) : 0.1);
            q0 = p0 * l; q0 += z3 * am; q0 += (zh3 - q0) * m * m;
            q1 = p1 * l; q1 += z4 * am; q1 += (zh4 - q1) * m * m;
            q2 = p2 * l; q2 += z5 * am; q2 += (zh5 - q2) * m * m;
          }
          v0 = r0 + (q0 - r0) * op; v1 = r1 + (q1 - r1) * op; v2 = r2 + (q2 - r2) * op;
        } else { v0 = r0; v1 = r1; v2 = r2; }
        /* AN EMITTER SPILLS ONLY ONTO SOMETHING. The test is the world under the cell: a sign over a
         * wall lights the wall, but an amber cloud-bar dash over open night sky (west, seed 7) has
         * nothing within a hundred metres to light, and it was printing hard-edged horizontal slabs
         * of (26,29,21) into a sky of (3,5,13). Sky elements carry a distance past SKY_D and are out
         * for the same reason. */
        var rim = y && wk === 1 && Wk[i - C] === 0, e = S && wk && d < SKY_D && L > 90 && EM[c] ? (L - 90) / 165 * 0.7 : 0;
        /* Lit regolith: grey with a breath of warmth, floors brighter than walls. Only partly
         * ink-weighted on the floor — the plain is one lit surface, and a weight that followed every
         * pebble's lum printed it as a grey checkerboard.
         *
         * THE DEPTH RAMP FADES THE PLAIN TOWARD THE HORIZON, NOT UP TO IT. It used to walk 0.6 -> 1.0
         * out to the depth ramp's end, which put the brightest grey of the whole floor in the last
         * row before the sky and cut it straight to black: a ruler-edged band across every lit frame
         * (seed 11 noon). It is 1 - 0.85 d^2 now, d the share of the ramp: square, so the near and
         * middle plain keep their light and only the far reach goes, down to 0.15 at the edge, where
         * the toe below takes it to ~1 level and the ground meets the sky without a seam. The base is
         * near half the old one (0.18 against 0.32 at the near end) and the ink share is 0.16 of 255
         * on top: about 1.9x between a bare cell and the brightest pebble, against 1.6x before, which
         * gives the plain back the texture the halving would have flattened and stops short of the
         * checkerboard. Tuned by eye on seeds 7, 11 and 42 from morning to dusk. The WALLS are wholly
         * ink-weighted: a shadow face on an airless world is black, and a constant here printed
         * every blank cell of every unlit rock face at one identical grey, a slab of cardboard. */
        var hk = wk && L ? (EM[c] ? 1.7 : 1.25) * L / 255 : 0;
        var mf = sun && kd ? sun * (kd === 2 ? (0.18 + 0.16 * L / 255) * (wd < FE ? (t = wd / FE, 1 - 0.85 * t * t) : 0.15) : 0.43 * L / 255) : 0;
        if (rim) { v0 = Math.max(v0, z6 * 0.9); v1 = Math.max(v1, z7 * 0.9); v2 = Math.max(v2, z8 * 0.9); }
        if (mf) { v0 += 150 * mf; v1 += 152 * mf; v2 += 154 * mf; }
        {
          /* THE TOE, v^2/(v+8): under ~8 the wash bends toward zero, above ~40 it is nearly linear.
           * A dim slate wall at night is UNLIT concrete and the doctrine is that it prints black;
           * without the toe every such cell carried a value of 3-6, under the visible threshold
           * one at a time and a grey veil over the whole frame together.
           *
           * THE HEADROOM CAP, 255 - 1.25 x the glyph's own printed channel: the wash may fill a
           * cell's gaps but never lift them toward the stroke that is already in it. A white sign
           * is not an emitter by swatch (white is what light LANDS on), so its letters took the
           * full 0.30 panel and the gaps between strokes filled with near-white: the '####/8888'
           * board in cyber night printed as a solid block and the frame's clipped pixels went from
           * 0.24% to 1.53%. The cap keys on what prints, not on the swatch id, so it catches every
           * bright cell whatever it is painted in and leaves a dim one alone. An EMITTER's cap is
           * 1.7 x its stroke, because the bloom is laid over a sign and not over a wall: at 1.25 the
           * big amber banner in cyber night (seed 7) still clipped its halo, 1.27% of the frame
           * against 0.24% with the field off, and at 1.7 it is 0.29%. And the SKY is never capped:
           * a backdrop cell's wash is the sky itself, and capping it under every bright dash
           * printed the frontier's noon sky as a field of dark squares where the dashes are. */
          v0 = v0 * v0 / (v0 + 8) * G; t = 255 - p0 * hk; u[o] = v0 < t ? v0 : t;
          v1 = v1 * v1 / (v1 + 8) * G; t = 255 - p1 * hk; u[o + 1] = v1 < t ? v1 : t;
          v2 = v2 * v2 / (v2 + 8) * G; t = 255 - p2 * hk; u[o + 2] = v2 < t ? v2 : t;
        }
        if (e > 0) {
          sp[o] = p0 * e; sp[o + 1] = p1 * e; sp[o + 2] = p2 * e;
          if (e0 < 0) e0 = y;
          e1 = y;
        }
      }
    }
    /* SPILL: a TENT, built as two box passes per axis, so it stays O(1) per cell whatever its size.
     * One box made a flat-topped pool with a step at its edge — around the yellow '888' sign a
     * visible rectangle behind the letters and a uniform skirt past them — and two boxes convolved
     * fall off linearly to nothing at the same 9 x 5 footprint, which is what light from a panel
     * does. That footprint is in REFERENCE cells (a round pool on 9:16 glass) scaled by frame.D, the
     * grid's density against the 200-column reference: a lamp lights the same patch of street at
     * 360 columns as at 200, rather than a quarter of it. The sum is normalised by the kernel's
     * area, so the pool's brightness does not change with density either — only how finely it is
     * drawn. Nothing spills on the Moon: there is no air to scatter it.
     *
     * THE GAIN IS 1.2, down from the box's 1.9, and it was set by a gate rather than by eye. A
     * tent the same size as the box puts three times the box's weight on an emitter's nearest
     * neighbours, so at 1.9 a cell beside a moving emitter stepped three times as hard: the holo
     * scan band, with its drift patched out, went from 9.6% to 10.3% of full scale per frame on the
     * composite at 400x120 (seed 555) against flicker-rate's 10% limit. 1.2 puts the nearest
     * neighbour back where the box had it and spends the saving at the pool's edge.
     *
     * ONLY OVER THE ROWS A POOL CAN REACH. The four passes and the sweep ran over the whole grid
     * whenever the world had a sky, and on a frame with no emitter that is four full-field box
     * filters of zeros: profiled at 400x120, cyber night, the passes were a tenth of the frame's
     * CPU and the stage cost 4.5 ms against 0.24 with the field off. e0..e1 are the first and last
     * rows that emitted. The pool's support is exactly that band grown by the two vertical radii,
     * and sp is zero outside it (it is cleared each frame and written only where a cell emits), so the passes
     * run on that slab as if it were the whole grid — a box truncated at the slab's edge sums the
     * same zeros the full grid would have — and every cell outside it is left alone, which is what
     * the sweep's threshold did to it anyway. No emitter, no passes at all. The result is the same
     * field to the byte (checked on five frames across four worlds); the saving is whatever share
     * of the rows carry no light, which is honest about how small it usually is. Measured at
     * 400x120: cyber night 4.34 -> 4.36 ms, unchanged, because its signs reach nearly every row;
     * west noon 3.86 -> 3.62; Edo dusk 3.86 -> 3.68. What it removes outright is the pathology —
     * a frame with nothing lit paying for four filters of nothing. */
    if (e0 >= 0) SPA = e0 * C * 3, SPB = (e1 + 1) * C * 3;
    if (S && e0 >= 0) {
      var Dn = f.D || 1, C3 = C * 3, h1 = Math.floor(2 * Dn), h2 = Math.ceil(2 * Dn), v1 = Math.floor(Dn), v2 = Math.ceil(Dn),
          A = 1.2 / ((2 * h1 + 1) * (2 * h2 + 1) * (2 * v1 + 1) * (2 * v2 + 1)),
          y0 = e0 - v1 - v2 > 0 ? e0 - v1 - v2 : 0, y1 = e1 + v1 + v2 < R - 1 ? e1 + v1 + v2 : R - 1,
          Rb = y1 - y0 + 1, a0 = y0 * C3, a1 = (y1 + 1) * C3,
          bs = sp.subarray(a0, a1), bp = tp.subarray(a0, a1), bq = tq.subarray(a0, a1);
      hbox(bs, bp, Rb, C, h1); hbox(bp, bq, Rb, C, h2); vbox(bq, bp, Rb, C3, v1); vbox(bp, bq, Rb, C3, v2);
      /* Two curves on the pool. A soft ceiling, because a big sign is its own emitter over its
       * whole box and the sum inside it climbed to a saturated slab; and the same toe as the mass,
       * so a pool's faint skirt dies to black instead of greying the negative space round it. An
       * emitter's own cell takes the pool at (1 - its emission): the sign is lit from inside, the
       * wall beside it from the sign. The headroom cap again last, over the sum. */
      /* A cell that emits nothing takes the pool whole: (1 - 0)^2 x t is t to the bit, so the
       * division is only paid by the emitters themselves, which are a few cells in a hundred. */
      /* AND A POOL TOO FAINT TO MOVE A BYTE IS NOT SWEPT AT ALL. The field is 8-bit: what is added
       * here lands on a whole number already in u, so an addition under half a level rounds straight
       * back to it (and the cap cannot take it lower — the mass loop above capped this same cell
       * with this same ceiling). The addition is v^2/(v+8) x G with v = 72p/(p+72), rising in the
       * pool p, so "under half a level" is "p under ps", ps being where it reaches 0.5: 2.34 at full
       * strength. The old cut was 0.02, which swept every cell a sign's skirt so much as touched —
       * most of a night frame — through two divisions a channel to write back the number it read.
       * Taken a thousandth early, so it is strictly inside the half level whatever the rounding. */
      var vs = (0.5 + Math.sqrt(0.25 + 16 * G)) / (2 * G), ps = 72 * vs / (72 - vs) * 0.999;
      if (!(ps > 0.02)) ps = 0.02;
      var thr = ps / A, se;
      for (i = y0 * C, j = a0; i < (y1 + 1) * C; i++, j += 3) if (tq[j] + tq[j + 1] + tq[j + 2] > thr && !(fk[i] === 3 && fd[i] < 0.1)) {
        o = fc[i] * 3; b = Wk[i] && fh[i] ? (EM[fc[i]] ? 1.7 : 1.25) * fl[i] / 255 : 0;
        for (k = 0; k < 3; k++) if ((t = tq[j + k] * A) > ps) {
          pc = PF[o + k]; se = sp[j + k];
          if (se === 0) v = t; else { v = 1 - se / (pc + 1); v *= v * t; }
          v = 72 * v / (v + 72);
          v = u[j + k] + v * v / (v + 8) * G; t = 255 - pc * b;
          u[j + k] = v < t ? v : t;
        }
      }
    }
    return u;
  }

  var Compose = {
    post: function (f, cam, t) {
      var D = CC && CC.Daylight;
      /* No fresh snapshot for THIS frame means the caller skipped world(f). Take it here, BEFORE
       * tone(), so the field is at least computed from an untoned world rather than a twice-toned
       * one. It is a degraded field — the elements are in it, lightning included — and it is
       * recorded as such: CONTRACT's render order is the thing to follow. */
      if (Compose.UNDER && !(W0 && W0.f === f)) world(f);
      setDayMix(D ? D.P.sky : 0, D ? D.P.sun : 0);
      tone(f);
      /* Switched off mid-run, the field it last wrote is cleared once rather than left to haunt
       * the glass under a frame that no longer asked for it. */
      if (Compose.UNDER) under(f, cam), W0.f = null;
      else if (f.uon) f.under.fill(0);
      f.uon = !!Compose.UNDER;
    },
    world: world,
    UNDER: 1,
    HUD: 1                      // the help strip's fade, 0..1 — hud.js writes it; see under()
  };

  /* HOW WIDE THE PAVEMENT IS, in metres from the building face to the kerb face, and it lives here
   * rather than in raycast.js because three files have to agree on it or the street comes apart:
   * raycast.js insets the carriageway by it (twice — once for the street the camera is in and once
   * for every junction mouth ahead of it), and street.js lays the crowd out against it. It was
   * written out as a literal 1.4 in all three, which is exactly the arrangement where one of them
   * gets changed and the kerb the pedestrians walk along stops being the kerb that is drawn.
   *
   * 2.15, up from 1.4. The kerb itself eats the first 0.34 m of it, so the walkable strip goes from
   * 1.06 m to 1.81 m — under two metres is still a narrow city pavement, but 1.06 m is narrower
   * than a doorway and it was the reason there was nowhere to put anything: a vending machine
   * standing 0.45 m off the wall and a bollard on the kerb line were the same object. */
  var PAVE = 2.15;

  return {
    PALETTE: PALETTE, P: P, GLYPHS: GLYPHS, g: g, GI: GI, PAVE: PAVE,
    tone: tone, Compose: Compose, EXPOSURE: EXPOSURE, EXPOSURE_DAY: EXPOSURE_DAY,
    setDayMix: setDayMix, get dayMix() { return dayMix; }, get daySun() { return daySun; },
    makeFrame: makeFrame, clearFrame: clearFrame, put: put, poke: poke,
    hash1: hash1, hash2: hash2, mulberry: mulberry,
    lerp: lerp, clamp: clamp, smooth: smooth, vnoise: vnoise,
    ELEMENTS: [], reducedMotion: false
  };
})();
if (typeof module !== 'undefined') module.exports = CC;
