# Location history

The map page has a **History** bar under the member buttons. Pick **Trail** or
**Heatmap**, a member (or all members) and a time range (last hour up to last
30 days).

* **Trail** draws each member's path in their own color. Older parts are
  fainter, a ring marks where the member was when the range starts, and the
  line breaks at teleports and floor changes instead of cutting across the
  map. Paths on other floors are drawn faint. Hover a trail to see when the
  member was there.
* **Heatmap** colors tiles by time spent there, on the floor being shown.
  Zoomed out, tiles are grouped into 2x2 or 4x4 cells so they stay visible.
  Hover a cell to see the time per member.
* **Area totals:** with the heatmap on, Shift+drag a box on the map (or press
  **Select area**, then drag, which also works on touch screens). A label on
  the box shows the total time inside it, the time per member, and the box
  size in tiles. It uses the same capped time as the heatmap and counts exact
  tiles, even when the heatmap is drawn in bigger cells. The box stays put
  while you pan and zoom, and updates when you change member or range. Click
  without dragging or press Esc to clear it.
* **Go to** centers the map on the history. The status text says how many
  points are on the floor being shown and which other floors have some.
* While history is on it refreshes every 30 seconds.

## How it is recorded

The backend only stores each member's latest position, so history starts the
day this server version first runs.

* Every 10 seconds, `location_history::start_location_history_recorder` looks
  at members whose coordinates changed since the last run and writes a row
  `(member, time, x, y, plane)` to `groupironman.location_history` if the
  position differs from the last recorded one. Standing still or being logged
  out writes nothing. `groupironman.location_latest` holds the last recorded
  position for change detection. The plugin's 4th "on a boat" value is not
  stored.
* Downsampling, run hourly: rows older than 3 days keep only the last row per
  minute, and rows older than 30 days keep only the last row per 10 minutes.
  So a member who is online all the time costs at most about 8,640 rows a day
  for the newest 3 days and 144 a day after 30 days. Rows are about 50 bytes
  with the index.
* Rows are deleted with the member (`ON DELETE CASCADE`).

The recorder reads the `members` table. It does not touch the update batcher.

### Heatmap time

Each point counts for the time until the next point, capped at 10 minutes
(`MAX_DWELL_MS` in `site/src/data/location-history.js`). Standing still and
being logged out look the same in the data, so without a cap the last spot
before logging out would always look like the most visited one.

## API

`GET /api/group/{group}/get-location-history?member=Alice&from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z`
(group token in the `Authorization` header). `member` is optional (all members
when left out); `from` and `to` default to the last 24 hours and can be at most
366 days apart. Returns:

```json
[{ "name": "Alice", "history": [[1764547200, 3222, 3218, 0], [1764547210, 3230, 3218, 0]] }]
```

Each point is `[unix seconds, x, y, plane]`. The first point is where the member
was when the range starts (it can be older than `from`). Members with no points
are left out.

## Testing it locally

* **Demo mode:** open `/demo`, go to Map and click Trail or Heatmap. The demo
  group makes up 30 days of play sessions around Lumbridge, Varrock, Falador
  and so on, including upstairs floors. This works while the dev site points
  at groupiron.men.
* **Against groupiron.men:** it says the server doesn't record location
  history, since groupiron.men has no such endpoint.
* **Local backend:** run the server and `npm run start:local-api` in `site/`,
  point the plugin at the local site, and walk around. A point is written at
  most every 10 seconds.
* **Tests:** `cargo test --test location_history_integration` and
  `npm test -- location-history` in `site/`.
