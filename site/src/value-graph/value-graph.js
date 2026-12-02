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
  cumulativeAddedSeries,
  valueAt,
  valueSummary,
} from "../data/value-history";

const SHARED_COLOR = "hsl(30, 35%, 55%)";
const SHARED_LABEL = "Group storage";
const TOTAL_LABEL = "Group total";
const PERIOD_LABELS = { Day: "24h", Week: "7d", Month: "30d", Year: "1y" };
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
      // Cumulative: each line starts at 0 and shows how much value was added
      // since the start of the period.
      const added = cumulativeAddedSeries(members);
      this.series = [
        { name: TOTAL_LABEL, isTotal: true, points: added.total },
        ...added.members.map((m) => ({ name: m.name, points: m.points })),
      ];
      this.createValueChart(start, now);
      this.createValueAddedTable(start, now);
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
            beginAtZero: this.view === "value-added",
            title: {
              display: true,
              text: `${this.view === "value-added" ? "Value added" : "Value"} (${PRICE_LABELS[this.priceType]} gp)`,
            },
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

  createValueAddedTable(start, now) {
    const days = (now - start) / (24 * 3600 * 1000);
    const perHour = this.period === "Day";
    const unit = perHour ? "hour" : "day";
    const units = perHour ? days * 24 : days;
    const rows = this.series.map((s) => {
      const added = s.points.length ? s.points[s.points.length - 1].value : null;
      const { borderColor } = this.datasetStyle(s);
      return `
<tr class="${s.isTotal ? "value-graph__total-row" : ""}">
  <td><span class="value-graph__dot" style="background: ${borderColor}"></span>${displayName(s.name)}</td>
  <td class="number">${signedGp(added)}</td>
  <td class="number">${added === null ? "\u2014" : signedGp(added / units)}</td>
</tr>`;
    });
    const [totalRow, ...memberRows] = rows;
    this.tableContainer.innerHTML = `
<table>
  <thead>
    <tr>
      <th>Owner</th>
      <th class="number">Added (${PERIOD_LABELS[this.period]})</th>
      <th class="number">Avg per ${unit}</th>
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
