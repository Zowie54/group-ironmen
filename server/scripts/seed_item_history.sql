-- Fill a DEVELOPMENT database with 30 days of fake item history so the item
-- history page has something to show. Do not run this against real data: it
-- replaces each member's bank (and the group storage) with the seeded items.
--
-- Usage (group must already exist, e.g. created on the site's create-group page):
--   psql -h 127.0.0.1 -U postgres -d group_ironmen -v group=YOUR_GROUP_NAME -f seed_item_history.sql
-- With the docker compose setup:
--   docker compose exec -T postgres psql -U postgres -d groupironman_db -v group=YOUR_GROUP_NAME < server/scripts/seed_item_history.sql

SELECT set_config('seed.group_name', :'group', false) AS seeded_group \gset

DO $$
DECLARE
  gid BIGINT;
  m RECORD;
  item INTEGER;
  items INTEGER[] := ARRAY[995, 385, 2434, 560, 1513];  -- coins, shark, prayer potion(4), death rune, magic logs
  base BIGINT;
  qty BIGINT;
  t TIMESTAMPTZ;
  new_bank INTEGER[];
BEGIN
  SELECT group_id INTO gid FROM groupironman.groups WHERE group_name = current_setting('seed.group_name');
  IF gid IS NULL THEN
    RAISE EXCEPTION 'No group named %', current_setting('seed.group_name');
  END IF;

  FOR m IN SELECT member_id, member_name FROM groupironman.members WHERE group_id = gid LOOP
    new_bank := ARRAY[]::INTEGER[];
    DELETE FROM groupironman.item_history WHERE member_id = m.member_id AND item_id = ANY(items);
    DELETE FROM groupironman.item_quantities_latest WHERE member_id = m.member_id AND item_id = ANY(items);

    FOREACH item IN ARRAY items LOOP
      -- Not everyone has everything.
      CONTINUE WHEN random() < 0.25;
      base := CASE item WHEN 995 THEN 5000000 WHEN 560 THEN 3000 ELSE 300 END;
      qty := (base * (0.5 + random()))::BIGINT;
      t := NOW() - interval '30 days';
      WHILE t < NOW() - interval '10 minutes' LOOP
        INSERT INTO groupironman.item_history (member_id, item_id, time, quantity)
        VALUES (m.member_id, item, t, qty)
        ON CONFLICT DO NOTHING;
        qty := GREATEST(0, qty + ((random() - 0.45) * base * 0.3)::BIGINT);
        t := t + (random() * interval '18 hours');
      END LOOP;
      INSERT INTO groupironman.item_quantities_latest (member_id, item_id, quantity)
      VALUES (m.member_id, item, qty)
      ON CONFLICT (member_id, item_id) DO UPDATE SET quantity = excluded.quantity;
      IF qty > 0 THEN
        new_bank := new_bank || ARRAY[item, LEAST(qty, 2147483647)::INTEGER];
      END IF;
    END LOOP;

    -- Make the live data agree with the last seeded point.
    UPDATE groupironman.members SET bank = new_bank WHERE member_id = m.member_id;
  END LOOP;
END $$;
