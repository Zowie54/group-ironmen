import { BaseElement } from "../base-element/base-element";
import { api } from "../data/api";
import {
  TRAIL_COLORS,
  boundsOnPlane,
  clipPoints,
  locationHistoryRanges,
  parseLocationHistory,
  pointsPerPlane,
} from "../data/location-history";
import { HEATMAP_COLORS } from "../canvas-map/canvas-map";

// Refetch while history is shown, so "last hour" keeps up with the present.
const HISTORY_REFRESH_MS = 30 * 1000;

export class MapPage extends BaseElement {
  constructor() {
    super();
  }

  html() {
    return `{{map-page.html}}`;
  }

  connectedCallback() {
    super.connectedCallback();
    this.render();
    this.worldMap = document.querySelector("#background-worldmap");
    document.querySelector(".authed-section").classList.add("no-pointer-events");
    this.worldMap.classList.add("interactable");
    this.playerButtons = this.querySelector(".map-page__focus-player-buttons");
    this.planeSelect = this.querySelector(".map-page__plane-select");

    this.planeSelect.value = this.worldMap.plane || 1;

    this.history = this.querySelector(".map-page__history");
    this.historyModeButtons = this.querySelectorAll(".map-page__history-modes button");
    this.historyMember = this.querySelector(".map-page__history-member");
    this.historyRange = this.querySelector(".map-page__history-range");
    this.historyLegend = this.querySelector(".map-page__history-legend");
    this.historyStatus = this.querySelector(".map-page__history-status");
    this.historyGoTo = this.querySelector(".map-page__history-goto");
    this.historySelectArea = this.querySelector(".map-page__history-select-area");
    this.historyMode = "off";
    this.historyRange.value = "24h";
    this.memberNames = [];
    this.historyModeButtons.forEach((button) =>
      this.eventListener(button, "click", () => this.setHistoryMode(button.dataset.mode))
    );
    this.eventListener(this.historyMember, "change", () => this.loadHistory());
    this.eventListener(this.historyRange, "change", () => this.loadHistory());
    this.eventListener(this.historyGoTo, "click", this.goToHistory.bind(this));
    this.eventListener(this.historySelectArea, "click", () => this.setAreaSelectMode(!this.areaSelectMode));
    this.eventListener(this.worldMap, "area-selected", this.handleAreaSelected.bind(this));
    this.updateHistoryControls();

    this.subscribe("members-updated", this.handleUpdatedMembers.bind(this));
    this.eventListener(this.playerButtons, "click", this.handleFocusPlayer.bind(this));
    this.eventListener(this.planeSelect, "change", this.handlePlaneSelect.bind(this));
    this.eventListener(this.planeSelect, "wheel", this.handlePlaneWheel.bind(this), { passive: false });
    this.eventListener(this.worldMap, "plane-changed", this.handlePlaneChange.bind(this));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.stopHistoryRefresh();
    this.worldMap.setLocationHistory(null);
    this.worldMap.setAreaSelectMode(false);
    this.worldMap.classList.remove("interactable");
    document.querySelector(".authed-section").classList.remove("no-pointer-events");
  }

  getSelectedPlane() {
    return parseInt(this.planeSelect.value, 10);
  }

  handlePlaneChange(evt) {
    const plane = evt.detail.plane;
    if (this.getSelectedPlane() !== plane) {
      this.planeSelect.value = plane;
    }
    this.updateHistoryStatus();
  }

  handlePlaneSelect() {
    this.worldMap.stopFollowingPlayer();
    this.worldMap.showPlane(this.getSelectedPlane());
  }

  handlePlaneWheel(event) {
    event.preventDefault();
    const current = this.getSelectedPlane();
    const direction = event.deltaY > 0 ? 1 : -1;
    const next = Math.min(Math.max(current + direction, 1), 4);
    if (next !== current) {
      this.planeSelect.value = next;
      this.handlePlaneSelect();
    }
  }

  handleUpdatedMembers(members) {
    let playerButtons = "";
    for (const member of members) {
      if (member.name === "@SHARED") continue;
      playerButtons += `<button type="button" class="men-button" player-name="${member.name}">${member.name}</button>`;
    }

    if (this.playerButtons) {
      this.playerButtons.innerHTML = playerButtons;
    }

    const names = members
      .map((member) => member.name)
      .filter((name) => name !== "@SHARED")
      .sort((a, b) => a.localeCompare(b));
    if (names.join("\n") !== this.memberNames.join("\n")) {
      this.memberNames = names;
      this.updateMemberOptions();
    }
  }

  // Colors follow the member (alphabetical order in the group), so picking a
  // single member doesn't repaint their trail.
  memberColor(name) {
    const index = this.memberNames.indexOf(name);
    return TRAIL_COLORS[(index < 0 ? this.memberNames.length : index) % TRAIL_COLORS.length];
  }

  updateMemberOptions() {
    if (!this.historyMember) return;
    const selected = this.historyMember.value;
    const options = ['<option value="">All members</option>'];
    for (const name of this.memberNames) {
      options.push(`<option value="${name}">${name}</option>`);
    }
    this.historyMember.innerHTML = options.join("");
    this.historyMember.value = this.memberNames.includes(selected) ? selected : "";
    if (this.historyMode !== "off") this.loadHistory();
  }

  setAreaSelectMode(enabled) {
    this.areaSelectMode = enabled;
    this.historySelectArea.classList.toggle("active", enabled);
    this.worldMap.setAreaSelectMode(enabled);
  }

  handleAreaSelected(event) {
    this.areaSelection = event.detail.selection;
    // Once a box is drawn, go back to panning so the map can be moved around it.
    if (this.areaSelection && !this.areaSelection.dragging && this.areaSelectMode) this.setAreaSelectMode(false);
    this.updateHistoryStatus();
  }

  setHistoryMode(mode) {
    const wasOff = this.historyMode === "off";
    if (mode !== "heatmap") this.setAreaSelectMode(false);
    this.historyMode = mode;
    this.updateHistoryControls();
    if (mode === "off") {
      this.stopHistoryRefresh();
      this.historyData = null;
      this.worldMap.setLocationHistory(null);
      return;
    }
    if (wasOff || !this.historyData) {
      this.loadHistory({ goTo: true });
    } else {
      this.showHistory();
    }
  }

  updateHistoryControls() {
    this.history.classList.toggle("map-page__history--on", this.historyMode !== "off");
    this.history.classList.toggle("map-page__history--heatmap", this.historyMode === "heatmap");
    this.historyModeButtons.forEach((button) =>
      button.classList.toggle("active", button.dataset.mode === this.historyMode)
    );
    this.updateHistoryLegend();
  }

  updateHistoryLegend() {
    if (this.historyMode === "heatmap") {
      const gradient = `linear-gradient(to right, ${HEATMAP_COLORS.join(", ")})`;
      this.historyLegend.innerHTML = `<span>Less<span class="map-page__history-ramp" style="background: ${gradient}"></span>More time</span>`;
    } else if (this.historyMode === "trail") {
      const names = this.historyData ? this.historyData.series.map((m) => m.name) : [];
      this.historyLegend.innerHTML = names
        .map(
          (name) =>
            `<span><span class="map-page__history-swatch" style="background: ${this.memberColor(
              name
            )}"></span>${name}</span>`
        )
        .join("");
    } else {
      this.historyLegend.innerHTML = "";
    }
  }

  stopHistoryRefresh() {
    if (this.historyRefresh) {
      window.clearInterval(this.historyRefresh);
      this.historyRefresh = null;
    }
  }

  async loadHistory({ goTo = false, quiet = false } = {}) {
    if (this.historyMode === "off") return;
    this.stopHistoryRefresh();
    this.historyRefresh = window.setInterval(() => this.loadHistory({ quiet: true }), HISTORY_REFRESH_MS);

    const member = this.historyMember.value || null;
    const to = Date.now();
    const from = to - locationHistoryRanges[this.historyRange.value];
    const request = (this.historyRequest = {});
    if (!quiet) this.historyStatus.innerText = "Loading...";

    let response;
    try {
      response = await api.getLocationHistory(member, from, to);
    } catch (err) {
      if (request !== this.historyRequest) return;
      this.stopHistoryRefresh();
      this.historyData = null;
      this.worldMap.setLocationHistory(null);
      this.historyStatus.innerText = err.message.includes("404")
        ? "This server doesn't record location history yet."
        : `Couldn't load history (${err.message}).`;
      return;
    }
    // A newer request (different member or range) was started meanwhile.
    if (request !== this.historyRequest || this.historyMode === "off") return;

    const series = parseLocationHistory(response)
      .map((m) => ({ name: m.name, color: this.memberColor(m.name), points: clipPoints(m.points, from, to) }))
      .filter((m) => m.points.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    this.historyData = { series, from, to };
    this.showHistory();
    if (goTo) this.goToHistory();
  }

  showHistory() {
    if (!this.historyData) return;
    this.worldMap.setLocationHistory({ mode: this.historyMode, ...this.historyData });
    this.updateHistoryLegend();
    this.updateHistoryStatus();
  }

  updateHistoryStatus() {
    if (!this.historyData || this.historyMode === "off") return;
    const counts = pointsPerPlane(this.historyData.series);
    const total = counts.reduce((a, b) => a + b, 0);
    this.historyGoTo.disabled = total === 0;
    if (total === 0) {
      this.historyStatus.innerText = "No movement recorded in this time range.";
      return;
    }
    const plane = this.getSelectedPlane() - 1;
    const others = counts
      .map((count, p) => ({ count, p }))
      .filter(({ count, p }) => count > 0 && p !== plane)
      .map(({ p }) => p + 1);
    let text = counts[plane] > 0 ? `${counts[plane].toLocaleString()} points on this plane.` : "Nothing on this plane.";
    if (others.length) text += ` Also on plane ${others.join(", ")}.`;
    if (this.historyMode === "heatmap" && !this.areaSelection) {
      text += " Shift+drag or Select area to total an area.";
    }
    this.historyStatus.innerText = text;
  }

  // Center the map on the history: on the selected plane if it has any,
  // otherwise on the plane with the most points.
  goToHistory({ onlyIfOffscreen = false } = {}) {
    if (!this.historyData) return;
    const counts = pointsPerPlane(this.historyData.series);
    let plane = this.getSelectedPlane() - 1;
    if (!counts[plane]) plane = counts.indexOf(Math.max(...counts));
    const bounds = boundsOnPlane(this.historyData.series, plane);
    if (!bounds) return;
    const x = Math.round((bounds.minX + bounds.maxX) / 2);
    const y = Math.round((bounds.minY + bounds.maxY) / 2);
    if (onlyIfOffscreen && plane === this.getSelectedPlane() - 1) {
      const inView = (px, py) => this.worldMap.isGameTileInView(px, py + 1);
      if (inView(bounds.minX, bounds.minY) || inView(bounds.maxX, bounds.maxY) || inView(x, y)) return;
    }
    this.worldMap.centerOnGamePosition(x, y, plane);
  }

  handleFocusPlayer(event) {
    const target = event.target;
    const playerName = target.getAttribute("player-name");
    this.worldMap.followPlayer(playerName);
  }
}
customElements.define("map-page", MapPage);
