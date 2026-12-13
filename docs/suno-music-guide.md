# Suno AI v6 Music Production Guide — *Beyond the Wall*

The game's adaptive music engine (`src/game/musicPlayer.ts`) automatically detects and plays custom **Suno AI** MP3 files placed in `public/audio/`, crossfading smoothly between story intro, main cardio chase, high-speed blizzard climax (`1.4x+` speed), and game over.

Until you drop your MP3s in, the game plays the built-in dark-fantasy orchestral synth fallback. The moment your MP3s exist in `public/audio/`, the HUD pill switches to **`♪ Suno Score`**.

---

## Where to Drop Your Suno MP3 Files

| File Path | When It Plays | Suno Duration | Target Feel |
| --- | --- | --- | --- |
| `public/audio/intro.mp3` | 3D Opening Story Cutscene (The Wall, Night King, Viserion) | Custom `0:40` | Dark brooding 6/8 swell (~90 BPM) |
| `public/audio/run_main.mp3` | Main Cardio Sprint (`1.0x – 1.4x` speed) | Custom `2:15` | **Galloping 6/8 War-Drum & Solo Cello Chase (138 BPM)** |
| `public/audio/run_climax.mp3` | High-Speed Blizzard Climax (`1.4x+` speed) | Custom `2:00` | **Frantic 6/8 Battle of the Bastards Climax (152 BPM)** |
| `public/audio/gameover.mp3` | *"And Now My Watch Has Ended"* Game Over Stinger | Custom `0:25` | Mournful solo cello lament (~68 BPM) |

---

## The Secret to the Authentic *Game of Thrones* Runner Sound

Two traps to avoid in Suno v6:
1. **Generic "Epic Orchestra" alone** drifts into bright, loose Disney/pirate marches with no driving beat.
2. **"Hybrid / Sub-Bass / Kick"** words push Suno v6 straight into Cyberpunk/Psytrance EDM — killing the Westeros world!

**The Sweet Spot (True Ramin Djawadi *Game of Thrones* DNA + Nonstop Running Pulse):**
- **100% Acoustic Medieval War Percussion** driving a **galloping 6/8 rhythm** (*DUM-da-da DUM-da-da*): pounded frame drums, bodhrán, deep medieval war toms, and taiko floor drums — tight and relentless, zero electronic kicks or synths!
- **Passionate, Gritty Solo Cello Lead:** Carrying a sweeping, tragic, memorable D-minor medieval melody right on top of the drums (this is the unmistakable *Game of Thrones* voice!).
- **Hammered Dulcimer & Fast Bowed Low Strings:** Locking in the forward running momentum.
- **Dark Low French Horns & Sweeping Wordless Choir:** Grand, tragic, wintry — never bright major-key trumpets, and never bro-y `"HO! HA!"` rave chants!

---

## Exact Suno v6 (`Advanced`) Settings Per Track

### Track 1 — `public/audio/run_main.mp3` *(Main Cardio Chase — Authentic GoT Gallop!)*

- **Mode:** `Advanced` (`v6`) · **Instrumental:** `ON`
- **Style Prompt:**
  ```text
  Dark medieval fantasy television score, D minor, 138 BPM, relentless galloping 6/8 acoustic war drums, pounding bodhran and deep medieval battle toms driving forward non-stop, passionate aggressive solo cello playing a sweeping tragic heroic melody, fast rhythmic hammered dulcimer ostinato, gritty bowed cellos and double basses, dark solemn French horns, haunting distant epic choir swells, cold winter battlefield urgency, authentic acoustic orchestra, Ramin Djawadi medieval drama, high-energy running momentum
  ```
- **Exclude styles** *(CRITICAL — blocks BOTH EDM synths AND cheesy pirate brass!)*:
  ```text
  electronic, synth, EDM, techno, psytrance, dubstep, trap, 808, drum machine, club kick, rave, cyberpunk, happy, bright, major key, pirate, disney, triumphant trumpet fanfare, comedy, slow breakdown, ambient pause, jazz, rock guitar, vocals, lyrics, shouting
  ```
- **More Options (Exact Sliders):**
  - **Vocal Gender:** Leave unset *(keep Instrumental ON so Suno doesn't add bro-y `"HO! HA!"` yells)*
  - **Duration:** `Custom` → **`2:15`**
  - **Max Mode:** **`On`**
  - **Weirdness:** **`40%`**
  - **Style Influence:** **`75%`**
  - **Variety:** **`Low`** *(keeps the galloping war drums locked from start to finish)*
  - **Personalize:** **`Off`**

---

### Track 2 — `public/audio/run_climax.mp3` *(High-Speed Blizzard Climax at `1.4x+` Speed)*

- **Mode:** `Advanced` (`v6`) · **Instrumental:** `ON`
- **Style Prompt:**
  ```text
  Intense dark medieval war battle orchestral score, D minor, 152 BPM, frantic thunderous acoustic taiko and medieval war drums in fast galloping 6/8 meter, ferocious virtuosic solo cello and urgent dark string section ostinato, hammered dulcimer arpeggios, roaring low French horns and trombones, dramatic tragic Latin-style orchestral choir soaring overhead, desperate winter survival climax, massive acoustic cinema percussion, relentless running energy, Ramin Djawadi epic battle intensity
  ```
- **Exclude styles:**
  ```text
  electronic, synth, EDM, techno, psytrance, dubstep, 808, club kick, cyberpunk, electric guitar, happy, bright, major key, pirate, disney, cheerful, slow bridge, quiet breakdown, jazz, pop vocals, shouting, lyrics
  ```
- **More Options:**
  - **Vocal Gender:** Leave unset
  - **Duration:** `Custom` → **`2:00`**
  - **Max Mode:** **`On`**
  - **Weirdness:** **`45%`**
  - **Style Influence:** **`78%`**
  - **Variety:** **`Low`**
  - **Personalize:** **`Off`**

---

### Track 3 — `public/audio/intro.mp3` *(3D Opening Story Cutscene — The Wall, Night King, Viserion)*

- **Mode:** `Advanced` (`v6`) · **Instrumental:** `ON`
- **Style Prompt:**
  ```text
  Dark medieval fantasy prestige television opening theme, D minor, 92 BPM, freezing arctic wind, haunting expressive solo cello playing a melancholic ancient northern melody, rhythmic hammered dulcimer pulse, deep distant medieval warhorn blasts, slow heavy acoustic war drum heartbeat building dread, dark ethereal choir swelling over brooding low strings, winter is coming atmosphere, authentic acoustic orchestra
  ```
- **Exclude styles:**
  ```text
  electronic, synth, EDM, techno, club kick, happy, bright, major key, upbeat, pirate, triumphant fanfare, cheerful, fast pop drums, rock, jazz, singing, lyrics
  ```
- **More Options:**
  - **Vocal Gender:** Leave unset
  - **Duration:** `Custom` → **`0:40`**
  - **Max Mode:** **`On`**
  - **Weirdness:** **`45%`**
  - **Style Influence:** **`75%`**
  - **Variety:** **`Normal`**
  - **Personalize:** **`Off`**

---

### Track 4 — `public/audio/gameover.mp3` *(Fallen / "Winter Claimed You" Stinger)*

- **Mode:** `Advanced` (`v6`) · **Instrumental:** `ON`
- **Style Prompt:**
  ```text
  Tragic somber medieval fantasy orchestral lament, D minor, 68 BPM, single deep acoustic war drum thud into howling northern winter wind, mournful solo cello descending melody, solemn low French horn chord fading slowly into cold silence, grim Westeros farewell outro
  ```
- **Exclude styles:**
  ```text
  electronic, synth, EDM, upbeat, fast, drums, happy, bright, major key, heroic fanfare, pop, singing, lyrics
  ```
- **More Options:**
  - **Duration:** `Custom` → **`0:25`**
  - **Max Mode:** **`On`**
  - **Weirdness:** **`35%`**
  - **Style Influence:** **`80%`**
  - **Variety:** **`Low`**
  - **Personalize:** **`Off`**
