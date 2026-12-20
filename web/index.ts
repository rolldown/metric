import { groupBy, trimEnd } from "lodash-es";
import { Entry, Metric, Plots } from "./types";
import { initDataSource } from "./data-source";
import "./style.css";

declare const Plotly: any;

type Theme = "dark" | "light";

const SERIES_COLORS: Record<Theme, Record<string, string>> = {
	dark: {
		rolldown: "#ff712a",
		vite: "#b39aff",
		esbuild: "#32f3e9",
		rspack: "#22ff73",
		parcel: "#f9b44e",
		"rolldown-swc": "#74D1FF",
		"rolldown-strictExecutionOrder": "#c8abfa",
		"rolldown-onDemandWrapping": "#ff8c59",
		"rome-ts": "#32f3e9",
		threejs10x: "#ff712a",
		"threejs10x-minify": "#22ff73",
	},
	light: {
		rolldown: "#d44803",
		vite: "#6c3bff",
		esbuild: "#0891b2",
		rspack: "#18794e",
		parcel: "#b45309",
		"rolldown-swc": "#0369a1",
		"rolldown-strictExecutionOrder": "#6f42c1",
		"rolldown-onDemandWrapping": "#c2410c",
		"rome-ts": "#0891b2",
		threejs10x: "#d44803",
		"threejs10x-minify": "#18794e",
	},
};

const FALLBACK_COLORS: Record<Theme, string[]> = {
	dark: [
		"#ff712a",
		"#b39aff",
		"#32f3e9",
		"#22ff73",
		"#f9b44e",
		"#f66f81",
		"#74D1FF",
		"#c8abfa",
		"#ff8c59",
		"#909098",
	],
	light: [
		"#d44803",
		"#6c3bff",
		"#0891b2",
		"#18794e",
		"#b45309",
		"#b8272c",
		"#0369a1",
		"#6f42c1",
		"#c2410c",
		"#625b6a",
	],
};

function getTheme(): Theme {
	return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function getPlotThemeColors(theme: Theme) {
	if (theme === "light") {
		return {
			tick: "#625b6a",
			grid: "#ecebe4",
			line: "#d9d7dd",
			spike: "#867e8e",
			hoverBg: "#ffffff",
			hoverText: "#16171d",
		};
	}
	return {
		tick: "#a49cb0",
		grid: "#24212e",
		line: "#3b3440",
		spike: "#867e8e",
		hoverBg: "#24212e",
		hoverText: "#ffffff",
	};
}

const METRIC_ICONS: Record<string, string> = {
	"peak memory":
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1"></rect><path d="M9 1v5M15 1v5M9 18v5M15 18v5M1 9h5M1 15h5M18 9h5M18 15h5"></path></svg>',
	"production build size":
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"></path><path d="m12 12 8-4.5M12 12v9M12 12 4 7.5"></path></svg>',
	"production build size (gzip)":
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 12h16M8 6l4 4 4-4M8 18l4-4 4 4"></path></svg>',
	"production build time":
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M13 2 3 14h8l-1 8 10-12h-8z"></path></svg>',
	"release binary size":
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><path d="m3.3 7 8.7 5 8.7-5M12 22V12"></path></svg>',
	"release compile time":
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l2.5 2.5M9 2h6"></path></svg>',
};

const DEFAULT_METRIC_ICON =
	'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 3v18h18M7 15l4-4 3 3 5-6"></path></svg>';

const RESET_ICON =
	'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5"></path></svg>';

const SERIES_ICON =
	'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"></path></svg>';

const CHEVRON_ICON =
	'<svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>';

interface PlotHandle {
	div: HTMLElement;
	traceNames: string[];
	swatches: HTMLElement[];
}

let cachedEntries: Entry[] = [];
let toastTimer: number | undefined;
let resizeObserver: ResizeObserver | undefined;
const activePlots: PlotHandle[] = [];

function hideChartTooltip() {
	const tooltip = document.getElementById("chart-tooltip");
	if (tooltip) tooltip.hidden = true;
}

function positionChartTooltip(tooltip: HTMLElement, clientX: number, clientY: number) {
	const pad = 12;
	const rect = tooltip.getBoundingClientRect();
	const w = rect.width || 270;
	const h = rect.height || 120;
	let left = clientX + 16;
	let top = clientY - 24;
	if (left + w + pad > window.innerWidth) {
		left = clientX - w - 16;
	}
	left = Math.max(pad, Math.min(left, window.innerWidth - w - pad));
	top = Math.max(pad, Math.min(top, window.innerHeight - h - pad));
	tooltip.style.left = `${left}px`;
	tooltip.style.top = `${top}px`;
}

function formatShortSha(sha: string): string {
	if (!sha) return "n/a";
	return /^[0-9a-f]{12,}$/i.test(sha) ? sha.slice(0, 7) : sha;
}

function getSeriesColor(name: string, index: number, theme: Theme = getTheme()): string {
	const map = SERIES_COLORS[theme];
	if (map[name]) return map[name];
	if (name.startsWith("threejs10x-minify")) return map["threejs10x-minify"];
	if (name.startsWith("threejs10x")) return map["threejs10x"];
	if (name.startsWith("rome-ts")) return map["rome-ts"];
	const fallbacks = FALLBACK_COLORS[theme];
	return fallbacks[index % fallbacks.length];
}

function formatDisplayValue(val: number, unit: string, isMemory: boolean): string {
	if (isMemory) return `${val.toFixed(1)} MB`;
	if (unit === "byte") {
		if (val >= 1e6) return `${(val / 1e6).toFixed(2)} MB`;
		if (val >= 1e3) return `${(val / 1e3).toFixed(1)} KB`;
		return `${val.toLocaleString()} B`;
	}
	if (unit === "ms") return `${val.toFixed(0)} ms`;
	if (unit === "s") return `${val.toFixed(2)} s`;
	return unit ? `${val} ${unit}` : `${val}`;
}

function parseQueryString(): [string, string] {
	const query = new URLSearchParams(location.search);
	return [query.get("start") || "", query.get("end") || ""];
}

function parseDateBound(dateStr: string, isEnd: boolean): number | undefined {
	if (!dateStr) return undefined;
	if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
		return new Date(`${dateStr}T${isEnd ? "23:59:59.999" : "00:00:00.000"}Z`).getTime();
	}
	const parsed = new Date(dateStr).getTime();
	return Number.isNaN(parsed) ? undefined : parsed;
}

function showNotification(htmlText: string) {
	const container = document.getElementById("notification")!;
	const message = document.getElementById("notification-message")!;
	message.innerHTML = htmlText;
	container.hidden = false;
	if (toastTimer !== undefined) {
		window.clearTimeout(toastTimer);
	}
	toastTimer = window.setTimeout(() => {
		container.hidden = true;
	}, 3000);
}

function getTimeFrameInputs(): [HTMLInputElement, HTMLInputElement] {
	const start = document.getElementById("input-start") as HTMLInputElement;
	const end = document.getElementById("input-end") as HTMLInputElement;
	return [start, end];
}

function setTimeFrameInputs(startStr: string, endStr: string) {
	const [startInput, endInput] = getTimeFrameInputs();
	startInput.value = startStr;
	endInput.value = endStr;

	const pill = document.getElementById("active-range-pill");
	if (pill) {
		pill.textContent =
			startStr || endStr
				? `${startStr || "Beginning"} → ${endStr || "Now"}`
				: "All history";
	}
}

function updateUrlQuery(startStr: string, endStr: string) {
	const url = new URL(location.href);
	if (startStr) url.searchParams.set("start", startStr);
	else url.searchParams.delete("start");
	if (endStr) url.searchParams.set("end", endStr);
	else url.searchParams.delete("end");
	history.replaceState({}, "", url.toString());
}

function updateActivePreset(days: number | null) {
	document.querySelectorAll<HTMLButtonElement>(".preset-btn").forEach((btn) => {
		const btnDays = Number(btn.dataset.presetDays);
		btn.classList.toggle("is-active", days !== null && btnDays === days);
	});
}

function renderJumpStrip(metricNames: string[]) {
	const strip = document.getElementById("section-jump-strip")!;
	const links = document.getElementById("section-jump-links")!;
	links.innerHTML = "";

	if (metricNames.length === 0) {
		strip.hidden = true;
		return;
	}

	for (const name of metricNames) {
		const a = document.createElement("a");
		a.className = "jump-link";
		a.href = `#${encodeURIComponent(`metric-${name}`)}`;
		a.innerHTML = METRIC_ICONS[name] ?? DEFAULT_METRIC_ICON;
		const span = document.createElement("span");
		span.textContent = name;
		a.appendChild(span);
		links.appendChild(a);
	}
	strip.hidden = false;
}

function cleanupPlots() {
	if (resizeObserver) {
		resizeObserver.disconnect();
	}
	while (activePlots.length > 0) {
		const handle = activePlots.pop()!;
		try {
			Plotly.purge(handle.div);
		} catch {
			// ignore already detached plot elements
		}
	}
}

function applyTheme(theme: Theme) {
	const root = document.documentElement;
	root.dataset.theme = theme;
	root.classList.toggle("dark", theme === "dark");
	localStorage.setItem("metric-theme", theme);
	const meta = document.querySelector('meta[name="theme-color"]');
	if (meta) {
		meta.setAttribute("content", theme === "light" ? "#d44803" : "#ff712a");
	}
	const toggle = document.getElementById("theme-toggle");
	if (toggle) {
		const next = theme === "light" ? "dark" : "light";
		toggle.setAttribute("aria-label", `Switch to ${next} mode`);
		toggle.setAttribute("title", `Switch to ${next} mode`);
	}

	const tc = getPlotThemeColors(theme);
	for (const handle of activePlots) {
		const colors = handle.traceNames.map((name, idx) => getSeriesColor(name, idx, theme));
		try {
			Plotly.relayout(handle.div, {
				"font.color": tc.tick,
				"xaxis.gridcolor": tc.grid,
				"xaxis.linecolor": tc.line,
				"xaxis.zerolinecolor": tc.line,
				"xaxis.tickfont.color": tc.tick,
				"xaxis.spikecolor": tc.spike,
				"yaxis.gridcolor": tc.grid,
				"yaxis.linecolor": tc.line,
				"yaxis.zerolinecolor": tc.line,
				"yaxis.tickfont.color": tc.tick,
				"yaxis.title.font.color": tc.tick,
			});
			Plotly.restyle(handle.div, {
				"line.color": colors,
				"hoverlabel.bgcolor": tc.hoverBg,
				"hoverlabel.bordercolor": colors,
				"hoverlabel.font.color": tc.hoverText,
			});
		} catch {
			// ignore detached plots
		}
		handle.swatches.forEach((swatch, idx) => {
			swatch.style.backgroundColor = colors[idx];
		});
	}
}

function initMetricContainer(metricSet: Set<string>, parent: HTMLElement) {
	const metricNames = Array.from(metricSet).sort();
	const metricContainerMap = new Map<string, HTMLElement>();

	for (const metricName of metricNames) {
		const section = document.createElement("section");
		section.className = "metric-section wrapper--ticks";

		const details = document.createElement("details");
		details.id = `metric-${metricName}`;
		details.open = true;

		const summary = document.createElement("summary");
		summary.className = "metric-summary";

		const left = document.createElement("span");
		left.className = "summary-left";
		left.innerHTML = CHEVRON_ICON;

		const title = document.createElement("h2");
		title.className = "metric-title";
		title.textContent = metricName;
		left.appendChild(title);

		const anchor = document.createElement("span");
		anchor.className = "metric-anchor";
		anchor.textContent = `#metric-${metricName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

		summary.append(left, anchor);
		details.appendChild(summary);

		const grid = document.createElement("div");
		grid.className = "charts-grid";
		details.appendChild(grid);

		section.appendChild(details);
		parent.appendChild(section);
		metricContainerMap.set(metricName, grid);
	}

	return { metricContainerMap, metricNames };
}

const EXCLUDED_SERIES = new Set(["webpack"]);

function normalizeEntryDict(
	entries: Record<string, Entry[]>,
): [Record<string, Metric>, Set<string>] {
	const map: Record<string, Metric> = Object.create(null);
	const metricSet = new Set<string>();

	Object.entries(entries).forEach(([key, value]) => {
		value.sort((a, b) => +a.timestamp - +b.timestamp);
		const data: Record<string, (number | undefined)[]> = {};
		const commit: (string | Record<string, string>)[] = [];
		const timestamp: number[] = [];
		const recordKeySet = new Set<string>();

		value.forEach((v) => {
			Object.keys(v.records).forEach((rk) => {
				if (!EXCLUDED_SERIES.has(rk)) {
					recordKeySet.add(rk);
				}
			});
		});
		for (const rk of recordKeySet) {
			data[rk] = [];
		}
		for (let i = 0; i < value.length; i++) {
			const v = value[i];
			for (const rk of recordKeySet) {
				const raw = v.records[rk];
				if (raw === undefined || raw === null) {
					data[rk].push(undefined);
				} else {
					const num = Number(raw);
					data[rk].push(Number.isNaN(num) ? undefined : num);
				}
			}
			commit.push(v.commit);
			timestamp.push(v.timestamp);
		}
		const last = value[value.length - 1];
		metricSet.add(last.metric);

		map[key] = {
			data: data as Record<string, number[]>,
			commit: commit as string[],
			timestamp,
			unit: last.unit,
			metric: last.metric,
			repoUrl: last.repoUrl,
		};
	});

	return [map, metricSet];
}

function renderChartCard(
	chartKey: string,
	metricName: string,
	definition: Plots,
	isMemory: boolean,
	displayUnit: string,
): HTMLElement {
	definition.data.sort((a, b) => a.name.localeCompare(b.name));

	// Assign colors matching the current theme palette
	const theme = getTheme();
	const tc = getPlotThemeColors(theme);
	definition.data.forEach((trace: any, idx: number) => {
		const color = getSeriesColor(trace.name, idx, theme);
		const isPrimary = trace.name.startsWith("rolldown") || trace.name.startsWith("threejs10x");
		trace.line = {
			...trace.line,
			shape: "hv",
			color,
			width: isPrimary ? 2.25 : 1.75,
		};
		trace.hoverlabel = {
			bgcolor: tc.hoverBg,
			bordercolor: color,
			font: {
				family: "JetBrains Mono, monospace",
				size: 12,
				color: tc.hoverText,
			},
		};
	});

	const card = document.createElement("article");
	card.className = "chart-card";

	// Header
	const header = document.createElement("header");
	header.className = "chart-card-header";

	const titleGroup = document.createElement("div");
	titleGroup.className = "chart-title-group";
	const title = document.createElement("h3");
	title.className = "chart-title";
	title.textContent = chartKey;
	const subtitle = document.createElement("p");
	subtitle.className = "chart-subtitle";
	subtitle.textContent = `UNIT: ${displayUnit.toUpperCase()} · STEP-LINE (HV) · CLICK POINT TO COPY COMMIT URL`;
	titleGroup.append(title, subtitle);

	const actions = document.createElement("div");
	actions.className = "chart-actions";

	const legendToggleBtn = document.createElement("button");
	legendToggleBtn.type = "button";
	legendToggleBtn.className = "chart-legend-toggle";
	legendToggleBtn.setAttribute("aria-expanded", "false");
	legendToggleBtn.title = "Show or hide series list";
	legendToggleBtn.innerHTML = `${SERIES_ICON}<span>Series (${definition.data.length})</span>`;

	const resetBtn = document.createElement("button");
	resetBtn.type = "button";
	resetBtn.className = "chart-reset-btn";
	resetBtn.title = "Show all series and reset zoom";
	resetBtn.innerHTML = `${RESET_ICON}<span>Reset</span>`;

	actions.append(legendToggleBtn, resetBtn);
	header.append(titleGroup, actions);
	card.appendChild(header);

	// Body: Plot well + custom interactive legend
	const body = document.createElement("div");
	body.className = "chart-body";

	const plotWell = document.createElement("div");
	plotWell.className = "plot-well";
	const plotDiv = document.createElement("div");
	plotDiv.className = "plot-mount";
	plotWell.appendChild(plotDiv);

	const legend = document.createElement("div");
	legend.className = "chart-legend";
	const legendHeader = document.createElement("div");
	legendHeader.className = "legend-header";
	legendHeader.textContent = "Series (click / dbl-click)";
	const legendList = document.createElement("div");
	legendList.className = "legend-list";
	legend.append(legendHeader, legendList);

	body.append(plotWell, legend);
	card.appendChild(body);

	const layout = {
		...definition.layout,
		autosize: true,
		height: window.innerWidth >= 640 ? 320 : 300,
		showlegend: false,
		paper_bgcolor: "rgba(0,0,0,0)",
		plot_bgcolor: "rgba(0,0,0,0)",
		font: {
			family: "JetBrains Mono, monospace",
			size: 11,
			color: tc.tick,
		},
		hovermode: "x",
		xaxis: {
			type: "date",
			tickformat: "%Y-%m-%d",
			gridcolor: tc.grid,
			linecolor: tc.line,
			zerolinecolor: tc.line,
			tickfont: { color: tc.tick, size: 11 },
			showspikes: true,
			spikemode: "across",
			spikesnap: "data",
			spikethickness: 1,
			spikecolor: tc.spike,
			spikedash: "dot",
			automargin: true,
		},
		yaxis: {
			title: {
				text: displayUnit,
				font: { color: tc.tick, size: 11 },
				standoff: 8,
			},
			rangemode: "tozero",
			gridcolor: tc.grid,
			linecolor: tc.line,
			zerolinecolor: tc.line,
			tickfont: { color: tc.tick, size: 11 },
			automargin: true,
		},
		margin: { l: 56, r: 16, t: 28, b: 36, pad: 4 },
	};

	const config = {
		responsive: true,
		displayModeBar: true,
		displaylogo: false,
		modeBarButtonsToRemove: ["lasso2d", "select2d"],
	};

	const swatches: HTMLElement[] = [];
	Plotly.newPlot(plotDiv, definition.data, layout, config);
	activePlots.push({
		div: plotDiv,
		traceNames: definition.data.map((t) => t.name),
		swatches,
	});
	Plotly.Plots.resize(plotDiv);

	if (resizeObserver) {
		resizeObserver.observe(plotWell);
	}

	// Click-to-copy commit URL
	(plotDiv as any).on("plotly_click", (data: any) => {
		const point = data.points?.[0];
		if (!point) return;
		const commitHash: string = point.customdata || point.hovertext;
		if (!commitHash) return;
		const repoUrl = point.data.repoUrl ?? "https://github.com/rolldown/rolldown";
		const url = repoUrl ? `${trimEnd(repoUrl, "/")}/commit/${commitHash}` : commitHash;
		navigator.clipboard?.writeText(url).catch(() => {});
		showNotification(`URL of commit <b>${url}</b> copied to clipboard`);
	});

	// Unified floating hover tooltip (matches design draft)
	let lastPointer = { x: 0, y: 0 };
	plotDiv.addEventListener("mousemove", (e) => {
		lastPointer = { x: e.clientX, y: e.clientY };
		const tooltip = document.getElementById("chart-tooltip");
		if (tooltip && !tooltip.hidden) {
			positionChartTooltip(tooltip, e.clientX, e.clientY);
		}
	});

	(plotDiv as any).on("plotly_hover", (data: any) => {
		const pts: any[] = (data.points || []).filter(
			(p: any) => p.y !== undefined && p.y !== null,
		);
		if (pts.length === 0) {
			hideChartTooltip();
			return;
		}

		const tooltip = document.getElementById("chart-tooltip");
		const headerEl = document.getElementById("tooltip-header");
		const rowsEl = document.getElementById("tooltip-rows");
		if (!tooltip || !headerEl || !rowsEl) return;

		const ev: MouseEvent | undefined = data.event;
		const clientX = ev?.clientX ?? lastPointer.x;
		const clientY = ev?.clientY ?? lastPointer.y;

		// Highlight the series closest vertically to the cursor
		const plotRect = plotDiv.getBoundingClientRect();
		let closestIdx = 0;
		let minDist = Infinity;
		pts.forEach((p, idx) => {
			if (p.yaxis && typeof p.yaxis.l2p === "function" && typeof p.yaxis.d2l === "function") {
				const py = plotRect.top + p.yaxis._offset + p.yaxis.l2p(p.yaxis.d2l(p.y));
				const dist = Math.abs(py - clientY);
				if (dist < minDist) {
					minDist = dist;
					closestIdx = idx;
				}
			}
		});
		const primary = pts[closestIdx] || pts[0];
		const rawDate = primary.x instanceof Date
			? primary.x.toISOString().slice(0, 10)
			: String(primary.x ?? "").slice(0, 10);
		const sha = primary.customdata || "";
		headerEl.textContent = `${rawDate} · commit ${formatShortSha(sha)}`;

		const sorted = pts
			.map((p, idx) => ({ p, isActive: idx === closestIdx }))
			.sort((a, b) => {
				const diff = Number(b.p.y) - Number(a.p.y);
				if (diff !== 0) return diff;
				return String(a.p.data?.name || "").localeCompare(String(b.p.data?.name || ""));
			});

		rowsEl.innerHTML = "";
		for (const { p, isActive } of sorted) {
			const row = document.createElement("div");
			row.className = isActive ? "tooltip-row is-active" : "tooltip-row";

			const nameWrap = document.createElement("span");
			nameWrap.className = "tooltip-name-wrap";

			const swatch = document.createElement("span");
			swatch.className = "tooltip-swatch";
			swatch.style.backgroundColor = p.data?.line?.color || "#ff712a";

			const nameEl = document.createElement("span");
			nameEl.className = "tooltip-name";
			nameEl.textContent = p.data?.name || "";

			nameWrap.append(swatch, nameEl);

			const valEl = document.createElement("span");
			valEl.className = "tooltip-value";
			valEl.textContent = formatDisplayValue(Number(p.y), displayUnit, isMemory);

			row.append(nameWrap, valEl);
			rowsEl.appendChild(row);
		}

		tooltip.hidden = false;
		positionChartTooltip(tooltip, clientX, clientY);
	});

	(plotDiv as any).on("plotly_unhover", hideChartTooltip);
	plotDiv.addEventListener("mouseleave", hideChartTooltip);

	// Interactive legend synced with Plotly traces
	const hiddenIndices = new Set<number>();

	function syncVisibility() {
		const visibilities = definition.data.map((_, i) =>
			hiddenIndices.has(i) ? "legendonly" : true,
		);
		Plotly.restyle(plotDiv, { visible: visibilities });
		legendList.querySelectorAll<HTMLButtonElement>(".legend-item").forEach((btn, i) => {
			btn.classList.toggle("is-hidden", hiddenIndices.has(i));
		});
	}

	definition.data.forEach((trace: any, idx: number) => {
		const color = trace.line.color;
		const ys: (number | undefined)[] = trace.y || [];
		let latest: number | undefined;
		for (let i = ys.length - 1; i >= 0; i--) {
			if (ys[i] !== undefined && ys[i] !== null) {
				latest = ys[i];
				break;
			}
		}

		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "legend-item";
		btn.title = `${trace.name} — click to toggle, double-click to solo`;

		const nameWrap = document.createElement("span");
		nameWrap.className = "legend-name-wrap";
		const swatch = document.createElement("span");
		swatch.className = "legend-swatch";
		swatch.style.backgroundColor = color;
		swatches.push(swatch);
		const nameEl = document.createElement("span");
		nameEl.className = "legend-name";
		nameEl.textContent = trace.name;
		nameWrap.append(swatch, nameEl);

		const valEl = document.createElement("span");
		valEl.className = "legend-value";
		valEl.textContent =
			latest !== undefined ? formatDisplayValue(latest, displayUnit, isMemory) : "";

		btn.append(nameWrap, valEl);

		btn.addEventListener("click", () => {
			if (hiddenIndices.has(idx)) hiddenIndices.delete(idx);
			else hiddenIndices.add(idx);
			syncVisibility();
		});

		btn.addEventListener("dblclick", () => {
			const allOthersHidden = definition.data.every(
				(_, i) => i === idx || hiddenIndices.has(i),
			);
			hiddenIndices.clear();
			if (!allOthersHidden) {
				definition.data.forEach((_, i) => {
					if (i !== idx) hiddenIndices.add(i);
				});
			}
			syncVisibility();
		});

		legendList.appendChild(btn);
	});

	legendToggleBtn.addEventListener("click", () => {
		const isOpen = body.classList.toggle("is-legend-open");
		legendToggleBtn.setAttribute("aria-expanded", String(isOpen));
		requestAnimationFrame(() => {
			try {
				Plotly.Plots.resize(plotDiv);
			} catch {
				// ignore
			}
		});
	});

	resetBtn.addEventListener("click", () => {
		hiddenIndices.clear();
		syncVisibility();
		Plotly.relayout(plotDiv, {
			"xaxis.autorange": true,
			"yaxis.autorange": true,
		});
	});

	return card;
}

function renderDashboard(startStr: string, endStr: string) {
	cleanupPlots();
	hideChartTooltip();
	setTimeFrameInputs(startStr, endStr);

	const container = document.getElementById("metrics-container")!;
	const emptyState = document.getElementById("empty-state")!;
	container.innerHTML = "";

	const startTs = parseDateBound(startStr, false);
	const endTs = parseDateBound(endStr, true);

	const filtered = cachedEntries.filter((entry) => {
		const lessThanEnd = endTs !== undefined ? entry.timestamp <= endTs : true;
		const biggerThanStart = startTs !== undefined ? entry.timestamp >= startTs : true;
		return lessThanEnd && biggerThanStart;
	});

	if (filtered.length === 0) {
		emptyState.hidden = false;
		renderJumpStrip([]);
		return;
	}
	emptyState.hidden = true;

	const metrics = groupBy(filtered, (item: Entry) => `${item.case}/${item.metric}`);
	const [normalizedEntryDict, metricSet] = normalizeEntryDict(metrics);
	const { metricContainerMap, metricNames } = initMetricContainer(metricSet, container);
	renderJumpStrip(metricNames);

	const plots = new Map<
		string,
		{ plot: Plots; metric: string; isMemory: boolean; displayUnit: string }
	>();

	for (const [
		series,
		{ unit, data, commit, timestamp, metric, repoUrl },
	] of Object.entries(normalizedEntryDict)) {
		let plotName = series;
		let seriesLabel: string | undefined;

		// Merge the per-suite "peak memory" plots into two compact charts: every
		// sourcemap suite in one, every other suite in the other.
		if (metric === "peak memory") {
			const caseName = series.slice(0, -`/${metric}`.length);
			const sourcemap = caseName.includes("sourcemap");
			plotName = `${sourcemap ? "all suites (sourcemap)" : "all suites"}/${metric}`;
			seriesLabel = caseName.replace(" (default)", "").replace("-sourcemap", "");
		}

		// Byte counts are unreadable on the axis and in the hover; show the
		// memory charts in MB instead.
		const isMemory = metric === "peak memory";
		const displayUnit = isMemory ? "MB" : unit;

		let entry = plots.get(plotName);
		if (!entry) {
			entry = {
				plot: { data: [], layout: {} },
				metric,
				isMemory,
				displayUnit,
			};
			plots.set(plotName, entry);
		}

		Object.entries(data).forEach(([key, value]) => {
			const yValues = isMemory
				? value.map((v) => (v === undefined ? undefined : v / 1e6))
				: value;
			const commits = commit.map((item: any) => {
				if (typeof item === "string") return item;
				if (item && typeof item === "object") return item[key] ?? "";
				return "";
			});
			const hoverLabels = yValues.map((v, i) => {
				if (v === undefined || v === null) return "";
				const formatted = formatDisplayValue(v, displayUnit, isMemory);
				const sha = commits[i];
				return sha ? `${formatted}<br>(${sha})` : formatted;
			});

			entry!.plot.data.push({
				name: seriesLabel
					? key === "rolldown"
						? seriesLabel
						: `${seriesLabel} (${key})`
					: key,
				mode: "lines",
				connectgaps: false,
				x: timestamp.map((n) => new Date(n)),
				y: yValues as any,
				customdata: commits,
				text: hoverLabels,
				hovertemplate: "%{text}",
				repoUrl,
			} as any);
		});
	}

	const sortedPlots = Array.from(plots.entries()).sort(([a], [b]) => a.localeCompare(b));
	for (const [plotKey, { plot, metric, isMemory, displayUnit }] of sortedPlots) {
		const card = renderChartCard(plotKey, metric, plot, isMemory, displayUnit);
		metricContainerMap.get(metric)?.appendChild(card);
	}
}

async function loadData() {
	const loadingState = document.getElementById("loading-state")!;
	const errorState = document.getElementById("error-state")!;
	const emptyState = document.getElementById("empty-state")!;
	const warningBanner = document.getElementById("warning-banner")!;

	loadingState.hidden = false;
	errorState.hidden = true;
	emptyState.hidden = true;
	warningBanner.hidden = true;

	try {
		const { entries, failedUrls } = await initDataSource();
		cachedEntries = entries;
		loadingState.hidden = true;

		if (failedUrls.length > 0) {
			warningBanner.textContent = `Some data sources could not be loaded: ${failedUrls.join(", ")}`;
			warningBanner.hidden = false;
		}

		const [startStr, endStr] = parseQueryString();
		renderDashboard(startStr, endStr);
	} catch (err) {
		loadingState.hidden = true;
		errorState.hidden = false;
		const msg = document.getElementById("error-message")!;
		msg.textContent =
			err instanceof Error ? err.message : "Could not fetch benchmark JSONL sources.";
	}
}

function setDays(n: number) {
	const timestamp = Date.now() - n * 1000 * 60 * 60 * 24;
	const startStr = new Date(timestamp).toISOString().split("T")[0];
	updateUrlQuery(startStr, "");
	updateActivePreset(n);
	renderDashboard(startStr, "");
}

function initUI() {
	if (typeof ResizeObserver !== "undefined") {
		let resizeRaf: number | undefined;
		resizeObserver = new ResizeObserver(() => {
			if (resizeRaf !== undefined) cancelAnimationFrame(resizeRaf);
			resizeRaf = requestAnimationFrame(() => {
				for (const handle of activePlots) {
					try {
						Plotly.Plots.resize(handle.div);
					} catch {
						// ignore
					}
				}
			});
		});
	}

	document.getElementById("theme-toggle")?.addEventListener("click", () => {
		applyTheme(getTheme() === "dark" ? "light" : "dark");
	});
	applyTheme(getTheme());

	document.getElementById("notification-close")?.addEventListener("click", () => {
		document.getElementById("notification")!.hidden = true;
	});

	document.getElementById("time-frame-form")?.addEventListener("submit", (e) => {
		e.preventDefault();
		const [startInput, endInput] = getTimeFrameInputs();
		updateUrlQuery(startInput.value, endInput.value);
		updateActivePreset(null);
		renderDashboard(startInput.value, endInput.value);
	});

	const clearFilter = () => {
		updateUrlQuery("", "");
		updateActivePreset(null);
		renderDashboard("", "");
	};

	document.getElementById("btn-reset-range")?.addEventListener("click", clearFilter);
	document.getElementById("empty-reset-btn")?.addEventListener("click", clearFilter);
	document.getElementById("error-retry-btn")?.addEventListener("click", () => loadData());

	document.querySelectorAll<HTMLButtonElement>(".preset-btn").forEach((btn) => {
		btn.addEventListener("click", () => {
			const days = Number(btn.dataset.presetDays);
			if (!Number.isNaN(days)) {
				setDays(days);
			}
		});
	});

	// Expose legacy global helper
	(window as any).setDays = setDays;
}

initUI();
loadData();
