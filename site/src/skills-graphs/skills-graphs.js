/* global Chart */
import { BaseElement } from "../base-element/base-element";
import { api } from "../data/api";
import { SkillName } from "../data/skill";
import { GroupData } from "../data/group-data";
import "../value-graph/value-graph";

// The views the graphs page can show. Value views price every item the group
// holds over time using get-items-history.
export const graphViews = [
  { id: "skills", label: "Skills XP" },
  { id: "value-ge", label: "Value (GE)", view: "value", price: "ge" },
  { id: "value-ha", label: "Value (HA)", view: "value", price: "ha" },
  { id: "value-added-ge", label: "Value added (GE)", view: "value-added", price: "ge" },
  { id: "value-added-ha", label: "Value added (HA)", view: "value-added", price: "ha" },
];

export class SkillsGraphs extends BaseElement {
  constructor() {
    super();
  }

  /* eslint-disable no-unused-vars */
  html() {
    const views = graphViews;
    const skillNames = Object.values(SkillName).sort((a, b) => {
      if (a === "Overall") return -1;
      if (b === "Overall") return 1;
      return a.localeCompare(b);
    });
    return `{{skills-graphs.html}}`;
  }
  /* eslint-enable no-unused-vars */

  connectedCallback() {
    super.connectedCallback();
    this.render();
    this.period = "Day";
    this.chartGeneration = 0;

    this.chartContainer = this.querySelector(".skills-graphs__chart-container");
    this.periodButtons = this.querySelectorAll(".skills-graphs__period-btn");
    this.refreshButton = this.querySelector(".skills-graphs__refresh");
    this.skillSelect = this.querySelector(".skills-graphs__skill-select");
    this.skillSelectContainer = this.querySelector(".skills-graphs__skill-select-container");
    this.viewButtons = this.querySelectorAll(".skills-graphs__view-btn");
    const viewParam = new URLSearchParams(window.location.search).get("view");
    this.viewId = graphViews.some((v) => v.id === viewParam) ? viewParam : "skills";
    this.viewButtons.forEach((btn) => {
      this.eventListener(btn, "click", this.handleViewChange.bind(this));
    });
    this.updateViewControls();
    this.selectedSkill = this.skillSelect.value;
    this.periodButtons.forEach((btn) => {
      this.eventListener(btn, "click", this.handlePeriodChange.bind(this));
    });
    this.eventListener(this.refreshButton, "click", this.handleRefreshClicked.bind(this));
    this.eventListener(this.skillSelect, "change", this.handleSkillSelectChange.bind(this));

    this.subscribeOnce("get-group-data", this.createChart.bind(this));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
  }

  handleSkillSelectChange() {
    this.selectedSkill = this.skillSelect.value;
    this.subscribeOnce("get-group-data", this.createChart.bind(this));
  }

  get currentView() {
    return graphViews.find((v) => v.id === this.viewId) || graphViews[0];
  }

  updateViewControls() {
    this.viewButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === this.viewId));
    this.skillSelectContainer.hidden = this.viewId !== "skills";
  }

  handleViewChange(event) {
    this.viewId = event.currentTarget.dataset.view;
    this.updateViewControls();
    // Keep the view in the URL so it survives a reload and can be shared.
    const url = new URL(window.location.href);
    if (this.viewId === "skills") url.searchParams.delete("view");
    else url.searchParams.set("view", this.viewId);
    window.history.replaceState(window.history.state, "", url);
    this.subscribeOnce("get-group-data", this.createChart.bind(this));
  }

  handlePeriodChange(event) {
    this.period = event.currentTarget.dataset.period;
    this.periodButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.period === this.period);
    });
    this.subscribeOnce("get-group-data", this.createChart.bind(this));
  }

  handleRefreshClicked() {
    this.subscribeOnce("get-group-data", this.createChart.bind(this));
  }

  async createChart() {
    const generation = ++this.chartGeneration;
    this.querySelector(".skills-graphs__loader-overlay")?.remove();
    const overlay = document.createElement("div");
    overlay.classList.add("skills-graphs__loader-overlay");
    const loader = document.createElement("div");
    loader.classList.add("loader");
    loader.innerHTML = "<div></div><div></div><div></div><div></div>";
    overlay.appendChild(loader);
    this.appendChild(overlay);

    const view = this.currentView;
    if (view.id !== "skills") {
      await this.createValueChart(view, generation, overlay);
      return;
    }

    try {
      const [skillDataForGroup] = await Promise.all([api.getSkillData(this.period), this.waitForChartjs()]);
      if (generation !== this.chartGeneration) return;
      skillDataForGroup.sort((a, b) => a.name.localeCompare(b.name));
      skillDataForGroup.forEach((playerSkillData) => {
        playerSkillData.skill_data.forEach((x) => {
          x.time = new Date(x.time);
          x.data = GroupData.transformSkillsFromStorage(x.data);
        });
        playerSkillData.skill_data.sort((a, b) => b.time - a.time);
      });

      overlay.remove();
      this.chartContainer.innerHTML = "";
      Chart.defaults.scale.grid.borderColor = "rgba(255, 255, 255, 0)";
      const style = getComputedStyle(document.body);
      Chart.defaults.color = style.getPropertyValue("--primary-text");
      Chart.defaults.scale.grid.color = style.getPropertyValue("--graph-grid-border");

      const skillGraph = document.createElement("skill-graph");
      skillGraph.skillDataForGroup = skillDataForGroup;
      skillGraph.setAttribute("data-period", this.period);
      skillGraph.setAttribute("skill-name", this.selectedSkill);
      this.chartContainer.appendChild(skillGraph);
    } catch (err) {
      overlay.remove();
      console.error(err);
      this.chartContainer.innerHTML = `Failed to load ${err}`;
    }
  }

  async createValueChart(view, generation, overlay) {
    let itemsHistory = null;
    let historyError = null;
    try {
      [itemsHistory] = await Promise.all([api.getItemsHistory(this.period), this.waitForChartjs()]);
    } catch (err) {
      console.error(err);
      historyError = err;
      await this.waitForChartjs();
    }
    if (generation !== this.chartGeneration) return;

    overlay.remove();
    this.chartContainer.innerHTML = "";
    const valueGraph = document.createElement("value-graph");
    valueGraph.itemsHistory = itemsHistory;
    valueGraph.historyError = historyError;
    valueGraph.setAttribute("data-period", this.period);
    valueGraph.setAttribute("data-view", view.view);
    valueGraph.setAttribute("data-price", view.price);
    this.chartContainer.appendChild(valueGraph);
  }

  async waitForChartjs() {
    if (!SkillsGraphs.chartJsScriptTag) {
      SkillsGraphs.chartJsScriptTag = document.createElement("script");
      SkillsGraphs.chartJsScriptTag.src = "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/3.9.1/chart.min.js";
      document.body.appendChild(SkillsGraphs.chartJsScriptTag);
    }

    while (typeof Chart === "undefined") {
      await new Promise((resolve) => setTimeout(() => resolve(true), 100));
    }
  }
}

customElements.define("skills-graphs", SkillsGraphs);
