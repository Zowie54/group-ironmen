# Item history

Clicking an item's name on the Items page opens `/group/item-history?id=<item id>`,
which charts how many of that item the group has had over time: the group
total, each member, and group storage. The wiki link moved to the item page
header. Potion storage cards still link to the wiki, because history does not
track potion doses.

## How it is recorded

The backend only stores current state, so history starts the day this server
version first runs. Older data does not exist anywhere and can't be backfilled.

* Every 5 minutes, `item_history::start_item_history_recorder` looks at members
  whose inventory, equipment, bank, rune pouch or seed vault changed since the
  last run, adds up each item across those containers, and writes a row to
  `groupironman.item_history` only for items whose total changed. When an item
  is gone, a 0 row is written. These are the same containers the Items page
  adds up. Group storage is the `@SHARED` member's bank.
* `groupironman.item_quantities_latest` holds the last recorded total per
  member and item for change detection.
* Downsampling, run hourly: rows older than 7 days keep only the last row per
  hour, and rows older than 60 days keep only the last row per day.
* Rows are deleted with the member (`ON DELETE CASCADE`).

The recorder reads the `members` table. It does not touch the update batcher.

## API

`GET /api/group/{group}/get-item-history?item_id=995` (group token in the
`Authorization` header) returns:

```json
[{ "name": "Alice", "history": [{ "time": "2026-12-01T00:00:00Z", "quantity": 150 }] },
 { "name": "@SHARED", "history": [] }]
```

Members with no rows for the item are left out. The page adds the live amount
from the group data as the final point.

## Testing it locally

* **Demo mode:** open `/demo` on the dev site (`npm start` in `site/`) and click
  any item name. The demo group makes up 30 days of history. This works even
  while the dev site points at groupiron.men.
* **Against groupiron.men:** the page loads, but groupiron.men has no history
  endpoint, so it says history isn't available and shows current amounts.
* **Local backend:** run Postgres and the server (`cargo run` in `server/` with
  a `config.toml` and `secret` file, after loading `server/src/sql/schema.sql`),
  then `npm run start:local-api` in `site/`. Create a group, point the plugin's
  server URL at the local site, and history fills in every 5 minutes as items
  change. To get a chart right away, seed fake data:

  ```sh
  psql -h 127.0.0.1 -U postgres -d group_ironmen -v group=YOUR_GROUP -f server/scripts/seed_item_history.sql
  ```

  The seed script replaces each member's bank. Use it on a dev database only.
* **Tests:** `cargo test --test item_history_integration` (needs the
  `group_ironmen_test` database, like the existing integration tests) and
  `npm test -- item-history` in `site/`.
