/* global Chart */
import { BaseElement } from "../base-element/base-element";
import { groupData } from "../data/group-data";
import { Item } from "../data/item";
import { memberInventoryFields } from "../data/member-data";
import { SkillGraph } from "../skill-graph/skill-graph";
import {
  FIXED_ITEM_VALUES,
  SHARED_MEMBER,
  buildValueSeries,
  formatGp,
  valueAddedPerBucket,
  valueAt,
  valueSummary,
} from "../data/value-history";

const SHARED_COLOR = "hsl(30, 35%, 55%)";
const SHARED_LABEL = "Group storage";
const TOTAL_LABEL = "Group total";
const PERIOD_LABELS = { Day: "24h", Week: "7d", Month: "30d", Year: "1y" };
const BUCKET_LABELS = { Day: "hour", Week: "day", Month: "day", Year: "month" };
const PRICE_LABELS = { ge: "GE", ha: "HA" };

function hslToHsla(color, alpha) {
  if (color && color.startsWith("hsl(")) {
    return color.replace("hsl(", "hsla(").replace(")", `, ${alpha})`);
  }
  return color;
}

function displayName(name) {
  return name === SHARED_MEMBER ? SHARED_LABEL : name;
}

function signedGp(value) {
  if (value === null || value === undefined) return "—";
  if (Math.round(value) === 0) return "0";
  const cls = value > 0 ? "value-graph__up" : "value-graph__down";
  return `<span class="${cls}">${value > 0 ? "+" : ""}${formatGp(value)}</span>`;
}

export function priceFunction(priceType) {
  if (priceType === "ha") {
    return (itemId) => FIXED_ITEM_VALUES[itemId] ?? Item.itemDetails?.[itemId]?.highalch ?? 0;
  }
  return (itemId) => FIXED_ITEM_VALUES[itemId] ?? Item.gePrices?.[itemId] ?? 0;
}

/** Live item totals per member, counting the same containers as the server. */
export function currentHoldings() {
  const result = new Map();
  for (const member of groupData.members.values()) {
    const quantities = new Map();
    for (const field of memberInventoryFields) {
      for (const [itemId, quantity] of member.itemQuantities?.[field] || []) {
        quantities.set(itemId, (quantities.get(itemId) || 0) + quantity);
      }
    }
    result.set(member.name, quantities);
  }
  return result;
}

export class ValueGraph extends BaseElement {
  constructor() {
    super();
  }

  html() {
    return `{{value-graph.html}}`;
  }

  connectedCallback() {
    super.connectedCallback();
    this.period = SkillGraph.normalizedPeriod(this.getAttribute("data-period"));
    this.view = this.getAttribute("data-view") === "value-added" ? "value-added" : "value";
    this.priceType = this.getAttribute("data-price") === "ha" ? "ha" : "ge";
    this.render();
    this.messageEl = this.querySelector(".value-graph__message");
    this.tableContainer = this.querySelector(".value-graph__table-container");
    this.ctx = this.querySelector("canvas").getContext("2d");
    this.create();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }

  get title() {
    const name = this.view === "value-added" ? "Value added" : "Value";
    return `${name} (${PRICE_LABELS[this.priceType]}) - ${PERIOD_LABELS[this.period]}`;
  }

  create() {
    const now = Date.now();
    const { start, members, total } = buildValueSeries(
      this.itemsHistory,
      priceFunction(this.priceType),
      currentHoldings(),
      now
    );
    this.series = [
      { name: TOTAL_LABEL, isTotal: true, points: total },
      ...members.map((m) => ({ name: m.name, points: m.points })),
    ];
    this.updateMessage(members);

    if (this.view === "value-added") {
      this.createValueAdded(now);
    } else {
      this.createValueChart(start, now);
      this.createValueTable();
    }
  }

  updateMessage(members) {
    const changes = (this.itemsHistory?.members || []).reduce((n, m) => n + (m.changes?.length || 0), 0);
    const starts = (this.itemsHistory?.members || []).reduce((n, m) => n + (m.start?.length || 0), 0);
    let message = "";
    if (this.historyError) {
      message = `Item history isn't available from this server (${this.historyError.message}). It needs the group's own server with item history recording. Showing current value only.`;
    } else if (changes === 0 && starts === 0 && members.length > 0) {
      message =
        "No item history recorded yet. The server saves a snapshot every few minutes when items change, so these graphs fill in over time.";
    }
    this.messageEl.innerHTML = message;
    this.insertAdjacentHTML(
      "beforeend",
      `<div class="value-graph__note">Past amounts are valued at today's ${
        this.priceType === "ha" ? "high alch values" : "GE prices"
      }, so changes come from items gained or spent, not price swings. Coins count at face value. Counts inventory, equipment, bank, rune pouch, seed vault and group storage (not potion storage).</div>`
    );
  }

  datasetStyle(seriesItem) {
    if (seriesItem.isTotal) {
      const color = getComputedStyle(document.body).getPropertyValue("--primary-text").trim() || "white";
      return { borderColor: color, backgroundColor: color, borderWidth: 2.5 };
    }
    if (seriesItem.name === SHARED_MEMBER) {
      return { borderColor: SHARED_COLOR, backgroundColor: hslToHsla(SHARED_COLOR, 0.6), borderWidth: 2 };
    }
    const color = groupData.members.get(seriesItem.name)?.color || "hsl(0, 0%, 60%)";
    return { borderColor: color, backgroundColor: hslToHsla(color, 0.6), borderWidth: 2 };
  }

  applyChartDefaults() {
    if (this.chart) this.chart.destroy();
    const style = getComputedStyle(document.body);
    Chart.defaults.color = style.getPropertyValue("--primary-text");
    Chart.defaults.scale.grid.color = style.getPropertyValue("--graph-grid-border");
    Chart.defaults.scale.grid.borderColor = "rgba(255, 255, 255, 0)";
  }

  titlePlugin() {
    return {
      display: true,
      text: this.title,
      font: { size: 18, family: "rsbold, ui-sans-serif, Arial, sans-serif" },
    };
  }

  createValueChart(start, end) {
    this.applyChartDefaults();
    const times = [...new Set(this.series.flatMap((s) => s.points.map((p) => p.time)))].sort((a, b) => a - b);
    const spanMs = end - start;

    const datasets = this.series.map((s) => ({
      type: "line",
      label: displayName(s.name),
      data: times.map((t) => ({ x: t, y: valueAt(s.points, t) ?? null })),
      stepped: true,
      fill: false,
      pointRadius: s.points.length <= 1 ? 4 : 0,
      pointHoverRadius: 4,
      pointHitRadius: 6,
      spanGaps: false,
      ...this.datasetStyle(s),
      backgroundColor: this.datasetStyle(s).borderColor,
    }));

    const formatTime = (value) => {
      const date = new Date(value);
      if (spanMs <= 2 * 24 * 3600 * 1000) {
        return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      }
      return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    };

    this.chart = new Chart(this.ctx, {
      type: "line",
      data: { datasets },
      options: {
        maintainAspectRatio: false,
        animation: false,
        parsing: false,
        normalized: true,
        interaction: { intersect: false, mode: "index" },
        plugins: {
          title: this.titlePlugin(),
          tooltip: {
            callbacks: {
              title: (items) => (items.length ? new Date(items[0].parsed.x).toLocaleString() : ""),
              label: (item) => `${item.dataset.label}: ${Math.round(item.parsed.y ?? 0).toLocaleString()} gp`,
            },
          },
        },
        scales: {
          x: {
            type: "linear",
            min: start,
            max: end,
            grid: { drawTicks: false, borderDash: [4, 4] },
            ticks: { callback: formatTime, maxTicksLimit: 8 },
          },
          y: {
            type: "linear",
            // Wealth changes are small next to the total, so let the axis
            // fit the data. Click a legend entry to hide a series.
            beginAtZero: false,
            title: { display: true, text: `Value (${PRICE_LABELS[this.priceType]} gp)` },
            ticks: { callback: formatGp },
            grid: { borderDash: [4, 4] },
          },
        },
      },
    });
  }

  createValueTable() {
    const rows = this.series.map((s) => {
      const summary = valueSummary(s.points);
      const { borderColor } = this.datasetStyle(s);
      return `
<tr class="${s.isTotal ? "value-graph__total-row" : ""}">
  <td><span class="value-graph__dot" style="background: ${borderColor}"></span>${displayName(s.name)}</td>
  <td class="number">${formatGp(summary.start)}</td>
  <td class="number">${formatGp(summary.end)}</td>
  <td class="number">${signedGp(summary.change)}</td>
</tr>`;
    });
    const [totalRow, ...memberRows] = rows;
    this.tableContainer.innerHTML = `
<table>
  <thead>
    <tr>
      <th>Owner</th>
      <th class="number">Start</th>
      <th class="number">Now</th>
      <th class="number">Change</th>
    </tr>
  </thead>
  <tbody>
    ${memberRows.join("")}
    ${totalRow}
  </tbody>
</table>`;
  }

  createValueAdded(now) {
    const dates = SkillGraph.datesForPeriod(this.period);
    const bucketStarts = dates.map((d) => d.getTime());
    const labels = SkillGraph.prototype.labelsForPeriod(this.period, dates);

    const memberSeries = this.series.filter((s) => !s.isTotal);
    const perMember = memberSeries.map((s) => ({
      series: s,
      added: valueAddedPerBucket(s.points, bucketStarts, now),
    }));
    // The group total is the sum of each member's change, so a member whose
    // history starts partway through doesn't show up as a jump.
    const totalAdded = bucketStarts.map((_, i) => {
      const known = perMember.map((m) => m.added[i]).filter((v) => v !== null);
      return known.length ? known.reduce((a, b) => a + b, 0) : null;
    });

    this.applyChartDefaults();
    const totalStyle = this.datasetStyle({ isTotal: true });
    const datasets = [
      {
        type: "line",
        label: TOTAL_LABEL,
        data: totalAdded,
        stack: "total",
        order: 0,
        tension: 0,
        pointRadius: 2,
        pointHoverRadius: 5,
        spanGaps: true,
        ...totalStyle,
      },
      ...perMember.map(({ series, added }) => {
        const style = this.datasetStyle(series);
        return {
          type: "bar",
          label: displayName(series.name),
          data: added,
          stack: "members",
          order: 1,
          borderColor: style.borderColor,
          backgroundColor: style.backgroundColor,
          borderWidth: 1,
        };
      }),
    ];

    this.chart = new Chart(this.ctx, {
      type: "bar",
      data: { labels, datasets },
      options: {
        maintainAspectRatio: false,
        animation: false,
        interaction: { intersect: false, mode: "index" },
        plugins: {
          title: this.titlePlugin(),
          tooltip: {
            filter: (item) => item.parsed.y !== null && item.parsed.y !== undefined,
            callbacks: {
              label: (item) => {
                const v = Math.round(item.parsed.y);
                return `${item.dataset.label}: ${v > 0 ? "+" : ""}${v.toLocaleString()} gp`;
              },
            },
          },
        },
        scales: {
          x: { stacked: true, grid: { drawTicks: false, borderDash: [4, 4] } },
          y: {
            stacked: true,
            title: {
              display: true,
              text: `Value added per ${BUCKET_LABELS[this.period]} (${PRICE_LABELS[this.priceType]} gp)`,
            },
            ticks: { callback: formatGp },
            grid: { borderDash: [4, 4] },
          },
        },
      },
    });

    this.createValueAddedTable([{ series: this.series[0], added: totalAdded }, ...perMember], labels);
  }

  createValueAddedTable(rowsData, labels) {
    const bucket = BUCKET_LABELS[this.period];
    const rows = rowsData.map(({ series, added }) => {
      const known = added.map((v, i) => ({ v, label: labels[i] })).filter((x) => x.v !== null);
      const sum = known.reduce((a, x) => a + x.v, 0);
      const avg = known.length ? sum / known.length : null;
      const best = known.reduce((b, x) => (b === null || x.v > b.v ? x : b), null);
      const worst = known.reduce((w, x) => (w === null || x.v < w.v ? x : w), null);
      const { borderColor } = this.datasetStyle(series);
      return `
<tr class="${series.isTotal ? "value-graph__total-row" : ""}">
  <td><span class="value-graph__dot" style="background: ${borderColor}"></span>${displayName(series.name)}</td>
  <td class="number">${known.length ? signedGp(sum) : "—"}</td>
  <td class="number">${signedGp(avg)}</td>
  <td class="number">${best ? `${signedGp(best.v)} <small>(${best.label})</small>` : "—"}</td>
  <td class="number">${worst ? `${signedGp(worst.v)} <small>(${worst.label})</small>` : "—"}</td>
</tr>`;
    });
    const [totalRow, ...memberRows] = rows;
    this.tableContainer.innerHTML = `
<table>
  <thead>
    <tr>
      <th>Owner</th>
      <th class="number">Added (${PERIOD_LABELS[this.period]})</th>
      <th class="number">Avg per ${bucket}</th>
      <th class="number">Best ${bucket}</th>
      <th class="number">Worst ${bucket}</th>
    </tr>
  </thead>
  <tbody>
    ${memberRows.join("")}
    ${totalRow}
  </tbody>
</table>`;
  }
}

customElements.define("value-graph", ValueGraph);
