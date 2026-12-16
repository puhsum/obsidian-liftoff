import { ItemView, WorkspaceLeaf } from "obsidian";
import type LiftOffPlugin from "../main";
import {
	computeStats,
	dayNumber,
	dayToDate,
	heatLevel,
	weekStart,
	type DashboardStats,
	type ExerciseStats,
} from "../utils/stats";

export const DASHBOARD_VIEW_TYPE = "liftoff-dashboard";

const HEATMAP_WEEKS = 26;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function localToday(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function prettyDate(date: string, withWeekday = false): string {
	const day = dayNumber(date);
	const d = new Date(day * 86_400_000);
	const base = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
	return withWeekday ? `${WEEKDAYS[(day + 3) % 7]} ${base}` : base;
}

function round1(n: number): string {
	return (Math.round(n * 10) / 10).toString();
}

export class DashboardView extends ItemView {
	private plugin: LiftOffPlugin;
	private tooltipEl: HTMLElement | null = null;
	private selectedExercise: string | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: LiftOffPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return DASHBOARD_VIEW_TYPE;
	}

	getDisplayText(): string {
		return "Liftoff - progress";
	}

	getIcon(): string {
		return "bar-chart-2";
	}

	onOpen(): Promise<void> {
		this.render();
		// Re-render when a workout note changes (e.g. a workout was just saved or merged).
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				const folder = this.plugin.settings.workoutFolder.replace(/\/$/, "") + "/";
				if (file.path.startsWith(folder)) this.render();
			})
		);
		return Promise.resolve();
	}

	render(): void {
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();
		container.addClass("ln-dashboard");

		const unit = this.plugin.settings.weightUnit;
		const stats = computeStats(this.plugin.workoutStore.getAllWorkouts(), localToday(), unit, 12);

		const header = container.createDiv({ cls: "ln-dash-header" });
		const back = header.createEl("button", { cls: "ln-dash-back", text: "← Home" });
		back.addEventListener("click", () => void this.plugin.showHomeView());
		header.createSpan({ cls: "ln-dash-title", text: "Progress" });

		if (stats.totalWorkouts === 0) {
			container.createDiv({ cls: "ln-empty-state", text: "No workouts logged yet. Your progress shows up here." });
			return;
		}

		this.tooltipEl = container.createDiv({ cls: "ln-dash-tooltip ln-hidden" });

		this.renderTiles(container, stats);
		this.renderHeatmap(container, stats);
		this.renderWeekly(container, stats);
		this.renderExerciseProgress(container, stats, unit);
		this.renderTopExercises(container, stats);
	}

	// ---------------------------------------------------------------- tooltip

	private bindTooltip(el: Element, text: () => string): void {
		const show = (evt: PointerEvent) => {
			if (!this.tooltipEl) return;
			this.tooltipEl.setText(text());
			this.tooltipEl.removeClass("ln-hidden");
			const host = this.tooltipEl.parentElement!.getBoundingClientRect();
			const r = el.getBoundingClientRect();
			const tipW = this.tooltipEl.offsetWidth;
			let left = r.left + r.width / 2 - host.left - tipW / 2;
			left = Math.max(4, Math.min(left, host.width - tipW - 4));
			this.tooltipEl.style.left = `${left}px`;
			this.tooltipEl.style.top = `${r.top - host.top + this.tooltipEl.parentElement!.scrollTop - this.tooltipEl.offsetHeight - 6}px`;
			el.addClass("ln-dash-hover");
			evt.stopPropagation();
		};
		const hide = () => {
			this.tooltipEl?.addClass("ln-hidden");
			el.removeClass("ln-dash-hover");
		};
		el.addEventListener("pointerenter", show as EventListener);
		el.addEventListener("pointerdown", show as EventListener);
		el.addEventListener("pointerleave", hide);
	}

	// ------------------------------------------------------------------ tiles

	private renderTiles(container: HTMLElement, s: DashboardStats): void {
		const tiles = container.createDiv({ cls: "ln-dash-tiles" });
		const tile = (label: string, value: string, sub: string) => {
			const t = tiles.createDiv({ cls: "ln-dash-tile" });
			t.createDiv({ cls: "ln-dash-tile-value", text: value });
			t.createDiv({ cls: "ln-dash-tile-label", text: label });
			t.createDiv({ cls: "ln-dash-tile-sub", text: sub });
		};
		tile("This week", String(s.thisWeek), s.thisWeek === 1 ? "workout" : "workouts");
		tile("Streak", String(s.weekStreak), s.weekStreak === 1 ? "week in a row" : "weeks in a row");
		tile("Last 30 days", String(s.last30Days), "workouts");
		tile("Cardio", String(s.cardioMinutes30d), "min, last 30 days");
	}

	// ---------------------------------------------------------------- heatmap

	private renderHeatmap(container: HTMLElement, s: DashboardStats): void {
		const section = container.createDiv({ cls: "ln-dash-section" });
		section.createDiv({ cls: "ln-dash-section-title", text: "Workout days" });
		section.createDiv({
			cls: "ln-dash-section-sub",
			text: `Last ${HEATMAP_WEEKS} weeks · darker = longer session · ${s.totalWorkouts} workouts total`,
		});

		const today = dayNumber(localToday());
		const firstWeek = weekStart(today) - (HEATMAP_WEEKS - 1) * 7;

		const wrap = section.createDiv({ cls: "ln-heatmap-wrap" });
		const labels = wrap.createDiv({ cls: "ln-heatmap-daylabels" });
		WEEKDAYS.forEach((d, i) => labels.createDiv({ text: i % 2 === 0 ? d : "" }));

		const scroller = wrap.createDiv({ cls: "ln-heatmap-scroll" });
		const months = scroller.createDiv({ cls: "ln-heatmap-months" });
		const grid = scroller.createDiv({ cls: "ln-heatmap" });
		grid.setAttr("role", "img");
		grid.setAttr("aria-label", `Workout calendar, ${s.totalWorkouts} workouts`);

		let lastMonth = -1;
		for (let w = 0; w < HEATMAP_WEEKS; w++) {
			const start = firstWeek + w * 7;
			const month = new Date(start * 86_400_000).getUTCMonth();
			months.createDiv({ cls: "ln-heatmap-month", text: month !== lastMonth ? MONTHS[month]! : "" });
			lastMonth = month;

			const col = grid.createDiv({ cls: "ln-heatmap-col" });
			for (let d = 0; d < 7; d++) {
				const day = start + d;
				const cell = col.createDiv({ cls: "ln-heatmap-cell" });
				if (day > today) {
					cell.addClass("ln-heatmap-future");
					continue;
				}
				const data = s.days.get(day);
				cell.addClass(`ln-heat-${heatLevel(data)}`);
				if (day === today) cell.addClass("ln-heatmap-today");
				this.bindTooltip(cell, () => {
					const date = prettyDate(dayToDate(day), true);
					if (!data) return `${date} · rest day`;
					const what = [...new Set(data.titles)].join(", ");
					return `${date} · ${what}${data.minutes ? ` · ${data.minutes} min` : ""}`;
				});
			}
		}
		// Show the most recent weeks first on narrow screens.
		window.setTimeout(() => (scroller.scrollLeft = scroller.scrollWidth), 0);

		const legend = section.createDiv({ cls: "ln-heatmap-legend" });
		legend.createSpan({ text: "Rest" });
		for (let l = 0; l <= 4; l++) legend.createDiv({ cls: `ln-heatmap-cell ln-heat-${l}` });
		legend.createSpan({ text: "75+ min" });
	}

	// ----------------------------------------------------------- weekly bars

	private renderWeekly(container: HTMLElement, s: DashboardStats): void {
		const section = container.createDiv({ cls: "ln-dash-section" });
		section.createDiv({ cls: "ln-dash-section-title", text: "Workouts per week" });

		const W = 320;
		const H = 140;
		const padL = 22;
		const padB = 20;
		const padT = 8;
		const plotH = H - padB - padT;
		const max = Math.max(3, ...s.weekly.map((w) => w.workouts));
		const n = s.weekly.length;
		const slot = (W - padL) / n;
		const barW = Math.max(6, slot - 6);

		const svg = section.createSvg("svg", {
			cls: "ln-dash-chart",
			attr: { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Workouts per week, last 12 weeks" },
		});

		// recessive grid
		for (let v = 0; v <= max; v += max > 6 ? 2 : 1) {
			const y = padT + plotH - (v / max) * plotH;
			svg.createSvg("line", { cls: "ln-chart-grid", attr: { x1: padL, x2: W, y1: y, y2: y } });
			svg.createSvg("text", { cls: "ln-chart-axis", attr: { x: padL - 6, y: y + 3, "text-anchor": "end" } }).textContent =
				String(v);
		}

		s.weekly.forEach((wk, i) => {
			const x = padL + i * slot + (slot - barW) / 2;
			const h = (wk.workouts / max) * plotH;
			const y = padT + plotH - h;
			if (wk.workouts > 0) {
				// rounded data end (top), square at the baseline
				const r = Math.min(4, barW / 2, h);
				const path = `M${x},${padT + plotH} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${padT + plotH} Z`;
				svg.createSvg("path", { cls: "ln-chart-bar", attr: { d: path } });
			}
			// generous hit target over the whole column
			const hit = svg.createSvg("rect", {
				cls: "ln-chart-hit",
				attr: { x: padL + i * slot, y: padT, width: slot, height: plotH },
			});
			this.bindTooltip(hit, () => {
				const mins = wk.minutes ? ` · ${wk.minutes} min` : "";
				return `Week of ${prettyDate(wk.weekStart)} · ${wk.workouts} workout${wk.workouts === 1 ? "" : "s"}${mins}`;
			});
			if (i % 3 === (n - 1) % 3) {
				svg.createSvg("text", {
					cls: "ln-chart-axis",
					attr: { x: x + barW / 2, y: H - 6, "text-anchor": "middle" },
				}).textContent = prettyDate(wk.weekStart);
			}
		});
	}

	// ------------------------------------------------------ exercise progress

	private metricLabel(ex: ExerciseStats, unit: string): string {
		if (ex.metric === "minutes") return "minutes";
		if (ex.metric === "maxReps") return "best set, reps";
		return `estimated 1-rep max, ${unit}`;
	}

	private metricValue(ex: ExerciseStats, i: number): number {
		const s = ex.sessions[i]!;
		if (ex.metric === "minutes") return s.seconds / 60;
		if (ex.metric === "maxReps") return s.maxReps;
		return s.est1RM;
	}

	private renderExerciseProgress(container: HTMLElement, s: DashboardStats, unit: string): void {
		const candidates = s.exercises.filter((e) => e.sessions.length >= 1);
		if (candidates.length === 0) return;

		const section = container.createDiv({ cls: "ln-dash-section" });
		const head = section.createDiv({ cls: "ln-dash-section-head" });
		head.createDiv({ cls: "ln-dash-section-title", text: "Exercise progress" });

		const select = head.createEl("select", { cls: "dropdown ln-dash-select" });
		for (const ex of candidates) {
			select.createEl("option", { value: ex.key, text: `${ex.name} (${ex.sessions.length})` });
		}
		if (!this.selectedExercise || !candidates.some((e) => e.key === this.selectedExercise)) {
			this.selectedExercise = candidates[0]!.key;
		}
		select.value = this.selectedExercise;

		const body = section.createDiv();
		const draw = () => {
			body.empty();
			const ex = candidates.find((e) => e.key === this.selectedExercise)!;
			this.renderExerciseChart(body, ex, unit);
		};
		select.addEventListener("change", () => {
			this.selectedExercise = select.value;
			draw();
		});
		draw();
	}

	private renderExerciseChart(body: HTMLElement, ex: ExerciseStats, unit: string): void {
		// Trend uses sessions with a measurable value (skips e.g. a set logged with 0 kg, or a 0:00 stop).
		const measured = ex.sessions
			.map((sess, i) => ({ sess, value: this.metricValue(ex, i) }))
			.filter((p) => p.value > 0);
		const recent = measured.slice(-20);
		const sessions = recent.map((p) => p.sess);
		const values = recent.map((p) => p.value);

		const best = values.length ? Math.max(...values) : 0;
		const last = values[values.length - 1] ?? 0;
		const first = values[0] ?? 0;
		const summary = body.createDiv({ cls: "ln-dash-ex-summary" });
		summary.createSpan({ cls: "ln-dash-ex-best", text: `${round1(ex.best)}` });
		summary.createSpan({ cls: "ln-dash-ex-best-label", text: ` all-time best · ${this.metricLabel(ex, unit)}` });
		if (values.length >= 2 && first > 0) {
			const pct = Math.round(((last - first) / first) * 100);
			const shown = recent.length < measured.length ? `Last ${recent.length} sessions: ` : "";
			summary.createDiv({
				cls: "ln-dash-section-sub",
				text: `${shown}${pct >= 0 ? "+" : ""}${pct}% from ${prettyDate(sessions[0]!.date)} to ${prettyDate(sessions[sessions.length - 1]!.date)}`,
			});
		}

		if (values.length >= 2) {
			const W = 320;
			const H = 150;
			const padL = 30;
			const padR = 10;
			const padT = 12;
			const padB = 20;
			const plotW = W - padL - padR;
			const plotH = H - padT - padB;
			const lo = Math.min(...values);
			const span = best - lo || Math.max(1, best * 0.1);
			const yMin = Math.max(0, lo - span * 0.15);
			const yMax = best + span * 0.15;
			const xAt = (i: number) => padL + (values.length === 1 ? plotW / 2 : (i / (values.length - 1)) * plotW);
			const yAt = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

			const svg = body.createSvg("svg", {
				cls: "ln-dash-chart",
				attr: { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${ex.name}: ${this.metricLabel(ex, unit)}` },
			});
			for (const v of [yMin, (yMin + yMax) / 2, yMax]) {
				const y = yAt(v);
				svg.createSvg("line", { cls: "ln-chart-grid", attr: { x1: padL, x2: W - padR, y1: y, y2: y } });
				svg.createSvg("text", { cls: "ln-chart-axis", attr: { x: padL - 6, y: y + 3, "text-anchor": "end" } }).textContent =
					String(Math.round(v));
			}
			const d = values.map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i)},${yAt(v)}`).join(" ");
			svg.createSvg("path", { cls: "ln-chart-line", attr: { d } });

			values.forEach((v, i) => {
				const isBest = v === best;
				svg.createSvg("circle", {
					cls: `ln-chart-dot${isBest ? " ln-chart-dot-best" : ""}`,
					attr: { cx: xAt(i), cy: yAt(v), r: 4 },
				});
				const hit = svg.createSvg("circle", { cls: "ln-chart-hit", attr: { cx: xAt(i), cy: yAt(v), r: 12 } });
				const sess = sessions[i]!;
				this.bindTooltip(hit, () => `${prettyDate(sess.date)} · ${this.sessionText(ex, sess, unit)}`);
			});
			for (const i of [0, values.length - 1]) {
				svg.createSvg("text", {
					cls: "ln-chart-axis",
					attr: { x: xAt(i), y: H - 5, "text-anchor": i === 0 ? "start" : "end" },
				}).textContent = prettyDate(sessions[i]!.date);
			}
		} else {
			body.createDiv({ cls: "ln-dash-section-sub", text: "Log this exercise again to see a trend." });
		}

		// Table view (the accessible / exact-numbers version of the chart)
		const table = body.createEl("table", { cls: "ln-dash-table" });
		const hr = table.createEl("thead").createEl("tr");
		hr.createEl("th", { text: "Date" });
		hr.createEl("th", { text: ex.metric === "minutes" ? "Time" : "Top set" });
		if (ex.metric === "est1RM") hr.createEl("th", { text: "Est. 1RM" });
		if (ex.metric !== "minutes") hr.createEl("th", { text: "Sets" });
		const tb = table.createEl("tbody");
		for (const sess of [...ex.sessions].reverse().slice(0, 8)) {
			const tr = tb.createEl("tr");
			tr.createEl("td", { text: prettyDate(sess.date) });
			tr.createEl("td", { text: this.sessionText(ex, sess, unit) });
			if (ex.metric === "est1RM") tr.createEl("td", { text: round1(sess.est1RM) });
			if (ex.metric !== "minutes") tr.createEl("td", { text: String(sess.sets) });
		}
	}

	private sessionText(ex: ExerciseStats, s: ExerciseStats["sessions"][number], unit: string): string {
		if (ex.metric === "minutes") {
			const m = Math.floor(s.seconds / 60);
			const sec = Math.round(s.seconds % 60);
			return `${m}:${String(sec).padStart(2, "0")}`;
		}
		if (ex.metric === "maxReps") return `${s.maxReps} reps`;
		return `${round1(s.topWeight)} ${unit} × ${s.topReps}`;
	}

	// ------------------------------------------------------------ top list

	private renderTopExercises(container: HTMLElement, s: DashboardStats): void {
		const section = container.createDiv({ cls: "ln-dash-section" });
		section.createDiv({ cls: "ln-dash-section-title", text: "Most trained" });
		const list = section.createDiv({ cls: "ln-dash-top" });
		for (const ex of s.exercises.slice(0, 8)) {
			const row = list.createDiv({ cls: "ln-dash-top-row" });
			row.createSpan({ cls: "ln-dash-top-name", text: ex.name });
			row.createSpan({
				cls: "ln-dash-top-meta",
				text: `${ex.sessions.length}× · last ${prettyDate(ex.lastDate)}`,
			});
			row.addEventListener("click", () => {
				this.selectedExercise = ex.key;
				this.render();
			});
		}
	}
}
