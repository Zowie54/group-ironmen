import { Item } from "./item";
import { SkillName } from "./skill";
import { Quest } from "./quest";
import { utility } from "../utility";
import { SkillGraph } from "../skill-graph/skill-graph";
import { GroupData } from "./group-data";
import { AchievementDiary } from "./diaries";
import { memberInventoryFields } from "./member-data";

class ExampleData {
  enable() {
    this.disable();
    this.reset();
    this.intervals = [
      utility.callOnInterval(this.doHealthUpdate.bind(this), 3000),
      utility.callOnInterval(this.doXpDrop.bind(this), 2000),
      utility.callOnInterval(() => {
        let plane = this.members["Zezima"].coordinates[2];
        plane += 1;
        if (plane > 3) plane = 0;
        this.members["Zezima"].coordinates = [
          this.members["Zezima"].coordinates[0] + 1,
          this.members["Zezima"].coordinates[1],
          plane,
        ];
      }, 1000),
    ];
  }

  disable() {
    if (this.intervals) {
      for (const interval of this.intervals) {
        clearInterval(interval);
      }

      this.intervals = [];
    }
  }

  reset() {
    this.members = {
      Zezima: {
        quests: Quest.randomQuestStates(),
        bank: [995, Math.floor(Math.random() * 25000000)],
        stats: [99, 99, 99, 99, 100, 100, 330],
        skills: Object.values(SkillName).map(() => Math.floor(Math.random() * 14000000)),
        equipment: Item.randomItems(14, 1),
        inventory: Item.randomItems(28),
        coordinates: [3029, 3000, 0],
        last_updated: "2022-01-23T01:34:06.104Z",
        diary_vars: AchievementDiary.randomDiaries(),
        potion_storage: this.randomPotionStorage(),
      },
      "group alt two": {
        rune_pouch: [563, 1922, 561, 5, 554, 15194],
        quests: Quest.randomQuestStates(),
        coordinates: [3029, 3000, 0],
        // coordinates: [3129, 3100, 0],
        stats: [55, 93, 13, 70, 75, 100, 330],
        skills: Object.values(SkillName).map(() => Math.floor(Math.random() * 14000000)),
        bank: [995, Math.floor(Math.random() * 5000000)],
        diary_vars: AchievementDiary.randomDiaries(),
        potion_storage: this.randomPotionStorage(),
        inventory: [
          26382,
          1,
          26384,
          1,
          26386,
          1,
          12791,
          1,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          6685,
          1,
          995,
          Math.floor(Math.random() * 5000000),
        ],
        equipment: [26382, 1, 0, 0, 0, 0, 0, 0, 26384, 1, 0, 0, 0, 0, 26386, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
      "Bank alt": {
        bank: [995, Math.floor(Math.random() * 5000000), ...Item.randomItems(500)],
        skills: Object.values(SkillName).map(() => Math.floor(Math.random() * 14000000)),
        stats: [7, 10, 10, 10, 100, 100, 309],
        equipment: Item.randomItems(14, 1),
        // coordinates: [3029, 3000, 0],
        coordinates: [3103, 3025, 0],
        quests: Quest.randomQuestStates(),
        diary_vars: AchievementDiary.randomDiaries(),
        potion_storage: this.randomPotionStorage(),
        interacting: {
          last_updated: "2050-01-01T00:00:00.000Z",
          name: "Goblin",
          ratio: 25,
          scale: 30,
          location: {
            x: 3104,
            y: 3025,
            plane: 0,
          },
        },
      },
      "@SHARED": {
        bank: [995, 1000000],
      },
    };
  }

  randomPotionStorage() {
    const potionIds = [2428, 113, 2430, 2432, 2434, 2444, 2452, 3008, 3032];
    const count = Math.floor(Math.random() * 5) + 1;
    const result = [];
    const used = new Set();
    for (let i = 0; i < count; ++i) {
      let id;
      do {
        id = potionIds[Math.floor(Math.random() * potionIds.length)];
      } while (used.has(id));
      used.add(id);
      result.push(id, Math.floor(Math.random() * 100) + 1);
    }
    return result;
  }

  getGroupData() {
    const groupData = Object.entries(this.members).map(([name, data]) => {
      return { name, ...data };
    });
    this.members = {
      "group alt two": {
        skills: this.members["group alt two"].skills,
      },
      Zezima: {
        coordinates: this.members["Zezima"].coordinates,
      },
      "Bank alt": {},
      "@SHARED": {},
    };
    return groupData;
  }

  doXpDrop() {
    this.members["group alt two"].skills[0] += 50;
  }

  doHealthUpdate() {
    this.members["group alt two"].stats = [Math.floor(Math.max(1, Math.random() * 93)), 93, 13, 70, 75, 100, 330];
  }

  getSkillData(period, groupData) {
    const dates = SkillGraph.datesForPeriod(period);
    const result = [];
    const skillNames = Object.values(SkillName);
    skillNames.sort((a, b) => a.localeCompare(b));

    for (const member of groupData.members.values()) {
      if (!member.skills) continue;
      const skillData = [];
      let s = skillNames.map((skillName) => member.skills[skillName].xp);

      for (const date of dates) {
        skillData.push({
          time: date.toISOString(),
          data: s,
        });
        s = s.map((x) => (Math.random() > 0.9 ? Math.round(x + Math.random() * 10000) : x));
      }

      const transformed = GroupData.transformSkillsFromStorage(s);
      for (const [skillName, xp] of Object.entries(transformed)) {
        member.skills[skillName].xp = xp;
      }

      if (this.members[member.name].skills) {
        this.members[member.name].skills = s;
      }

      result.push({
        name: member.name,
        skill_data: skillData,
      });
    }

    return result;
  }

  // Fake item history for the demo group: a random walk per member over the
  // last 30 days that ends at the member's current amount.
  getItemHistory(itemId, groupData) {
    const now = Date.now();
    const start = now - 30 * 24 * 3600 * 1000;
    const result = [];
    for (const member of groupData.members.values()) {
      const current = member.totalItemQuantity(itemId);
      if (!current) continue;

      const points = [];
      let quantity = current;
      let time = now - Math.random() * 3600 * 1000;
      while (time > start) {
        points.push({ time: new Date(time).toISOString(), quantity });
        const step = Math.max(1, Math.round(current * 0.15 * Math.random()));
        quantity = Math.max(0, quantity + (Math.random() > 0.55 ? step : -step));
        time -= Math.random() * 2 * 24 * 3600 * 1000;
      }
      points.reverse();
      result.push({ name: member.name, history: points });
    }
    return result;
  }

  // Fake location history for the demo group: a few play sessions a day over
  // the last 30 days, skilling at a spot, walking between nearby places and
  // teleporting to far ones. Seeded by member name so the demo looks the same
  // on every load. Sampled like the server: every 10s for the last 3 days,
  // then one point a minute.
  getLocationHistory(member, from, to) {
    if (!this.locationHistoryCache) this.locationHistoryCache = new Map();
    const names = Object.keys(this.members || {}).filter((name) => name !== "@SHARED");
    const result = [];
    for (const name of names) {
      if (member && member !== name) continue;
      if (!this.locationHistoryCache.has(name)) {
        this.locationHistoryCache.set(name, ExampleData.generateLocationHistory(name, Date.now()));
      }
      const points = this.locationHistoryCache.get(name);
      const history = [];
      let before;
      for (const point of points) {
        if (point[0] * 1000 <= from) before = point;
        else if (point[0] * 1000 <= to) history.push(point);
      }
      if (before) history.unshift(before);
      if (history.length) result.push({ name, history });
    }
    return result;
  }

  static generateLocationHistory(name, now) {
    let seed = 0;
    for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    const random = () => {
      // mulberry32
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (list) => list[Math.floor(random() * list.length)];

    // [x, y, plane] of real places, with how far a member wanders while there.
    const places = [
      { at: [3222, 3218, 0], radius: 6 }, // Lumbridge castle courtyard
      { at: [3208, 3220, 2], radius: 3 }, // Lumbridge castle bank, top floor
      { at: [3185, 3436, 0], radius: 3 }, // Varrock west bank
      { at: [3164, 3487, 0], radius: 8 }, // Grand Exchange
      { at: [3013, 3355, 0], radius: 3 }, // Falador east bank
      { at: [3087, 3233, 0], radius: 5 }, // Draynor willows
      { at: [3094, 3491, 0], radius: 4 }, // Edgeville bank
      { at: [3293, 3174, 0], radius: 6 }, // Al Kharid
      { at: [3286, 3365, 0], radius: 4 }, // Varrock east mine
      { at: [3041, 3236, 0], radius: 5 }, // Port Sarim
      { at: [3109, 3162, 1], radius: 3 }, // Wizards' Tower, first floor
      { at: [3253, 3266, 0], radius: 7 }, // Lumbridge cows
    ];
    // Each member has a few favorite spots they go back to.
    const favorites = [pick(places), pick(places), pick(places), pick(places)];

    const day = 24 * 3600 * 1000;
    const points = [];
    let last = null;
    const push = (t, x, y, plane) => {
      const point = [Math.floor(t / 1000), Math.round(x), Math.round(y), plane];
      if (last && last[1] === point[1] && last[2] === point[2] && last[3] === point[3]) return;
      if (last && point[0] <= last[0]) return;
      points.push(point);
      last = point;
    };
    const stepFor = (t) => (now - t < 3 * day ? 10 * 1000 : 60 * 1000);

    for (let dayStart = now - 30 * day; dayStart < now; dayStart += day) {
      const sessions = 1 + Math.floor(random() * 3);
      const starts = Array.from({ length: sessions }, () => dayStart + random() * day).sort((a, b) => a - b);
      for (let t of starts) {
        if (last && t <= last[0] * 1000) continue;
        const end = Math.min(now - 60 * 1000, t + (40 + random() * 110) * 60 * 1000);
        let place = random() < 0.8 ? pick(favorites) : pick(places);
        let [x, y, plane] = place.at;
        while (t < end) {
          // Skill or bank around the spot for a while.
          const stayUntil = Math.min(end, t + (5 + random() * 25) * 60 * 1000);
          while (t < stayUntil) {
            // Shuffle a tile or two at a time, staying near the spot.
            x = Math.max(
              place.at[0] - place.radius,
              Math.min(place.at[0] + place.radius, x + Math.round(random() * 4 - 2))
            );
            y = Math.max(
              place.at[1] - place.radius,
              Math.min(place.at[1] + place.radius, y + Math.round(random() * 4 - 2))
            );
            push(t, x, y, plane);
            t += stepFor(t) * (1 + Math.floor(random() * 6));
          }
          if (t >= end) break;

          // Then go somewhere else: walk if it's close, otherwise teleport.
          const next = random() < 0.7 ? pick(favorites) : pick(places);
          const [nx, ny, nplane] = next.at;
          const distance = Math.max(Math.abs(nx - x), Math.abs(ny - y));
          if (nplane === plane && distance < 250) {
            const steps = Math.ceil(distance / 3 / (stepFor(t) / 1000));
            const wobble = (random() * 2 - 1) * Math.min(40, distance / 4);
            for (let i = 1; i <= steps && t < end; ++i) {
              t += stepFor(t);
              const f = i / steps;
              const bend = Math.sin(f * Math.PI) * wobble;
              push(t, x + (nx - x) * f + bend, y + (ny - y) * f - bend / 2, plane);
            }
          } else {
            t += stepFor(t);
            push(t, nx, ny, nplane);
          }
          place = next;
          [x, y, plane] = next.at;
        }
      }
    }
    return points;
  }

  // Fake history of every item for the demo group, for the wealth graphs.
  // Walks backwards from each member's current items: at each fake recorder
  // run a few items had a smaller (sometimes larger) amount before, so wealth
  // mostly grows over the window.
  getItemsHistory(period, groupData) {
    const days = { Day: 1, Week: 7, Month: 30, Year: 365 }[period] || 1;
    const runs = { Day: 24, Week: 50, Month: 90, Year: 200 }[period] || 24;
    const now = Date.now();
    const since = now - days * 24 * 3600 * 1000;
    const members = [];

    for (const member of groupData.members.values()) {
      const quantities = new Map();
      for (const item of member.itemsIn(...memberInventoryFields)) {
        quantities.set(item.id, (quantities.get(item.id) || 0) + item.quantity);
      }
      if (quantities.size === 0) continue;

      const ids = [...quantities.keys()];
      const times = Array.from({ length: runs }, () => since + Math.random() * (now - since)).sort((a, b) => b - a);
      const changes = [];
      for (const time of times) {
        const items = [];
        const picked = new Set();
        const count = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; ++i) {
          const id = ids[Math.floor(Math.random() * ids.length)];
          const quantity = quantities.get(id) || 0;
          if (picked.has(id)) continue;
          picked.add(id);
          items.push(id, quantity);
          const factor = Math.random() < 0.1 ? 0 : 0.6 + Math.random() * 0.48;
          quantities.set(id, Math.round(quantity * factor));
        }
        changes.push({ time: new Date(time).toISOString(), items });
      }
      changes.reverse();

      const start = [];
      for (const [id, quantity] of quantities) {
        if (quantity > 0) start.push(id, quantity);
      }
      members.push({ name: member.name, start, changes });
    }

    return { since: new Date(since).toISOString(), members };
  }

  getCollectionLog() {
    return {};
  }
}

const exampleData = new ExampleData();

export { exampleData };
