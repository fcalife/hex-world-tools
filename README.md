# Hex World Tools

A static site for running the hex-map game. It has no backend: game state is stored in `data/*.json` and published with git.

- `data/map.json`: the hex grid and terrain, one string per row with one letter per hex. `w` is water.
- `data/world.json`: nations (territory, range, seafaring) and users (tags).
- `src/hex.js`: grid math and the diplomatic-range search.
- `tools/digitize.py`: a one-off script that built `map.json` from `data/map-source.webp`.

## Run

```bash
npm run dev
```

Then open http://localhost:8000. Run the tests with `npm test`.

## GM workflow

1. Choose **GM** under "Viewing as".
2. Paint terrain or territory, and edit nations and users. Edits are saved as a draft in your browser.
3. Click **Export**. Replace `data/map.json` and `data/world.json` with the exported files, then commit and push.

## Access

Access is based on the honor code. Each user has tags: a nation's information is tagged with its id, `public` is everyone's, and `*` is the GM. Players open the site with `?as=<user-id>`, or pick themselves from the dropdown.
