# The demo film

The film is made from code. [Remotion](https://www.remotion.dev) asks for one frame at a time, and three.js draws it.

## How it is made

1. **Voice.** `voice/cut.py` cuts the recording into nine lines. `voice/words.py` finds the time of every word.
2. **Time.** `src/lib/time.ts` turns those word times into scenes and captions. Every scene starts on a beat of the music. If the voice changes, the pictures and the sounds move with it.
3. **Cloth.** `cloth/pattern.mjs` holds the cut of a T-shirt. `cloth/sim.mjs` hangs it, drops it and puts it on a body that is never drawn, and saves the movement.
4. **Pictures.** Each file in `src/scenes` is one scene. `src/world/studio.ts` averages 48 quick pictures into one frame. The camera, the light and the time differ a little in each of them, which gives soft shadows and motion blur.
5. **Sound.** `sound/cues.ts` lists when each sound comes. `sound/make.py` makes the music and all effects from plain math and mixes them with the voice. `voice/check.py` lets a speech recognizer listen to the mix and lists every word that it does not understand.
6. **The app.** `app.mjs` records one take of the app that is online. `app-cut.py` fits it to the voice. Only the waiting time runs faster.

## Make it again

The recorded voice is private and not in this repo. You need nine files, `public/voice/01.wav` to `09.wav`, with one line of the script in each. The other steps make the rest.

```sh
npm install
uv run --python 3.11 --with torch==2.6.0 --with torchaudio==2.6.0 --with soundfile --with numpy python voice/words.py
for name in hang drop rise worn-a worn-b worn-c worn-d worn-e; do npm run cloth -- $name; done
node app.mjs take && uv run --with pillow python app-cut.py take
npm run cues && npm run sound
npm run film && npm run finish && npm run captions
```

`finish` turns the raw render into the file to upload, a small copy for a phone and the thumbnail. All of them land in `out`.

`npm run dev` opens the film in Remotion Studio. `npm run shots -- sheet.jpg 1.5 12 30-34@0.5` puts frames from those seconds on one sheet.

## What is real

- The two fibs in the first scene and in "My real test with Clothsy" happened in a real try-on on December 24, 2026. The film shows them on 3D copies of the shirts.
- The half moon that turns into a full moon in the second scene is an example, not a result.
- The counts 19, 2 and 9 come from the sample check in the app. The update with 1 better and 3 worse is simulated too, and the film says so.
- The numbers 198, 188, 10, 167 and 193 come from blind tests on simulated pictures. The How we measure page of the app lists them.
- The screen recording in the last scene shows the app that is online. The site has no Clothsy key, so the pictures it checks there are simulated.
- Nobody was filmed and no person was generated for the film.
