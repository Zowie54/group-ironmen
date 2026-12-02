/* global Chart */
import { BaseElement } from "../base-element/base-element";
import { api } from "../data/api";
import { groupData } from "../data/group-data";
import { Item } from "../data/item";
import {
  SHARED_MEMBER,
  buildItemHistorySeries,
  clipSeries,
  itemHistoryPeriods,
  seriesSummary,
  valueAt,
} from "../data/item-history";

const CHART_JS_URL = "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/3.9.1/chart.min.js";
const SHARED_COLOR = "hsl(30, 35%, 55%)";
const TOTAL_LABEL = "Group total";
const PERIOD_LABELS = { Day: "24h", Week: "7d", Month: "30d", Year: "1y", All: "all time" };
const SHARED_LABEL = "Group storage";

function hslToHsla(color, alpha) {
  if (color && color.startsWith("hsl(")) {
    return color.replace("hsl(", "hsla(").replace(")", `, ${alpha})`);
  }
  return color;
}

function displayName(name) {
  return name === SHARED_MEMBER ? SHARED_LABEL : name;
}

function formatChange(change) {
  if (change === 0) return "0";
  const cls = change > 0 ? "item-history-page__up" : "item-history-page__down";
  return `<span class="${cls}">${change > 0 ? "+" : ""}${change.toLocaleString()}</span>`;
}

function formatAxisQuantity(value) {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${+(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${+(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${+(value / 1e3).toFixed(1)}k`;
  return value.toLocaleString();
}

export async function waitForChartjs() {
  if (typeof Chart !== "undefined") return;
  if (!document.querySelector(`script[src="${CHART_JS_URL}"]`)) {
    const script = document.createElement("script");
    script.src = CHART_JS_URL;
    document.body.appendChild(script);
  }
  while (typeof Chart === "undefined") {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export class ItemHistoryPage extends BaseElement {
  constructor() {
    super();
  }

  /* eslint-disable no-unused-vars */
  html() {
    return `{{item-history-page.html}}`;
  }
  /* eslint-enable no-unused-vars */

  static get itemIdFromLocation() {
    const id = parseInt(new URLSearchParams(window.location.search).get("id"), 10);
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  connectedCallback() {
    super.connectedCallback();
    this.itemId = ItemHistoryPage.itemIdFromLocation;
    this.period = "All";
    this.history = null;
    this.loadGeneration = (this.loadGeneration || 0) + 1;
    this.innerHTML = `<div class="item-history-page__message">Loading...</div>`;
    this.subscribeOnce("get-group-data", this.initialize.bind(this));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }

  async initialize() {
    if (!this.isConnected) return;
    const generation = this.loadGeneration;
    this.itemValid = this.itemId !== null && Item.itemDetails?.[this.itemId] !== undefined;
    this.render();
    if (!this.itemValid) {
      this.querySelector(
        ".item-history-page__body"
      ).innerHTML = `<div class="item-history-page__message">No item with that id.</div>`;
      return;
    }

    this.messageEl = this.querySelector(".item-history-page__message");
    this.tableContainer = this.querySelector(".item-history-page__table-container");
    this.ctx = this.querySelector("canvas").getContext("2d");
    this.periodButtons = this.querySelectorAll(".item-history-page__period-btn");
    this.periodButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.period === this.period);
      this.eventListener(btn, "click", this.handlePeriodChange.bind(this));
    });

    try {
      const [history] = await Promise.all([api.getItemHistory(this.itemId), waitForChartjs()]);
      if (generation !== this.loadGeneration || !this.isConnected) return;
      this.history = history;
      this.historyError = null;
    } catch (err) {
      if (generation !== this.loadGeneration || !this.isConnected) return;
      console.error(err);
      this.history = [];
      this.historyError = err;
      await waitForChartjs();
    }

    this.update();
    // Redraw when the live quantity changes so the line always ends at the
    // current amount, even between server snapshots.
    this.subscribe(`item-update:${this.itemId}`, () => this.update());
  }

  handlePeriodChange(event) {
    this.period = event.currentTarget.dataset.period;
    this.periodButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.period === this.period));
    this.update();
  }

  currentQuantities() {
    const result = {};
    for (const member of groupData.members.values()) {
      result[member.name] = member.totalItemQuantity(this.itemId);
    }
    return result;
  }

  update() {
    if (!this.isConnected || this.history === null) return;
    const now = Date.now();
    const { members, total } = buildItemHistorySeries(this.history, this.currentQuantities(), now);

    const periodMs = itemHistoryPeriods[this.period];
    const earliest = total.length ? total[0].time : now;
    const start = isFinite(periodMs) ? now - periodMs : earliest;

    const series = [
      { name: TOTAL_LABEL, isTotal: true, points: clipSeries(total, start) },
      ...members.map((m) => ({ name: m.name, points: clipSeries(m.points, start) })),
    ];

    this.updateMessage(members);
    this.createChart(series, Math.min(start, now - 3600 * 1000), now);
    this.createTable(series);
  }

  updateMessage(members) {
    const recordedPoints = (this.history || []).reduce((n, m) => n + m.history.length, 0);
    if (this.historyError) {
      this.messageEl.innerHTML = `Item history isn't available from this server (${this.historyError.message}). It needs the group's own server with item history recording. Showing current amounts only.`;
    } else if (recordedPoints === 0 && members.length > 0) {
      this.messageEl.innerHTML =
        "No history recorded for this item yet. The server saves a snapshot every few minutes when amounts change, so the chart fills in over time.";
    } else if (members.length === 0) {
      this.messageEl.innerHTML = "Nobody in the group has had this item since history recording started.";
    } else {
      this.messageEl.innerHTML = "";
    }
  }

  datasetStyle(seriesItem) {
    if (seriesItem.isTotal) {
      const color = getComputedStyle(document.body).getPropertyValue("--primary-text").trim() || "white";
      return { borderColor: color, backgroundColor: color, borderWidth: 2.5 };
    }
    if (seriesItem.name === SHARED_MEMBER) {
      return { borderColor: SHARED_COLOR, backgroundColor: hslToHsla(SHARED_COLOR, 0.12), borderWidth: 2 };
    }
    const color = groupData.members.get(seriesItem.name)?.color || "hsl(0, 0%, 60%)";
    return { borderColor: color, backgroundColor: hslToHsla(color, 0.12), borderWidth: 2 };
  }

  createChart(series, start, end) {
    if (this.chart) this.chart.destroy();
    const style = getComputedStyle(document.body);
    Chart.defaults.color = style.getPropertyValue("--primary-text");
    Chart.defaults.scale.grid.color = style.getPropertyValue("--graph-grid-border");
    Chart.defaults.scale.grid.borderColor = "rgba(255, 255, 255, 0)";

    // Put every dataset on the same set of x values so the tooltip can list
    // all series at the hovered time.
    const times = [...new Set(series.flatMap((s) => s.points.map((p) => p.time)))].sort((a, b) => a - b);
    const spanMs = end - start;

    const datasets = series.map((s) => ({
      type: "line",
      label: displayName(s.name),
      data: times.map((t) => ({ x: t, y: valueAt(s.points, t) ?? null })),
      stepped: true,
      fill: false,
      // A lone point (no history yet) would be invisible as a line.
      pointRadius: s.points.length <= 1 ? 4 : 0,
      pointHoverRadius: 4,
      pointHitRadius: 6,
      spanGaps: false,
      ...this.datasetStyle(s),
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
          title: {
            display: true,
            text: `${Item.itemName(this.itemId)} - ${PERIOD_LABELS[this.period]}`,
            font: { size: 18, family: "rsbold, ui-sans-serif, Arial, sans-serif" },
          },
          tooltip: {
            callbacks: {
              title: (items) => (items.length ? new Date(items[0].parsed.x).toLocaleString() : ""),
              label: (item) => `${item.dataset.label}: ${(item.parsed.y ?? 0).toLocaleString()}`,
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
            beginAtZero: true,
            title: { display: true, text: "Quantity" },
            ticks: {
              precision: 0,
              callback: formatAxisQuantity,
            },
            grid: { borderDash: [4, 4] },
          },
        },
      },
    });
  }

  createTable(series) {
    const rows = series.map((s) => {
      const summary = seriesSummary(s.points);
      const { borderColor } = this.datasetStyle(s);
      return `
<tr class="${s.isTotal ? "item-history-page__total-row" : ""}">
  <td><span class="item-history-page__dot" style="background: ${borderColor}"></span>${displayName(s.name)}</td>
  <td class="number">${summary.end.toLocaleString()}</td>
  <td class="number">${formatChange(summary.change)}</td>
</tr>`;
    });

    // Total row goes last in the table.
    const [totalRow, ...memberRows] = rows;
    this.tableContainer.innerHTML = `
<table>
  <thead>
    <tr>
      <th>Owner</th>
      <th class="number">Now</th>
      <th class="number">Change (${PERIOD_LABELS[this.period]})</th>
    </tr>
  </thead>
  <tbody>
    ${memberRows.join("")}
    ${totalRow}
  </tbody>
</table>`;
  }
}

customElements.define("item-history-page", ItemHistoryPage);
