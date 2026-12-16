import { App, Modal } from "obsidian";
import {
	catalogFacets,
	displayName,
	mediaUrl,
	searchCatalog,
	type Catalog,
	type CatalogExercise,
} from "../utils/catalog";

const PAGE = 40;

function titleCase(s: string): string {
	return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Media is © Gym visual: always shown with the attribution, never stored. */
function renderMedia(el: HTMLElement, catalog: Catalog, path: string, cls: string, alt: string): void {
	el.createEl("img", {
		cls,
		attr: { src: mediaUrl(catalog, path), alt, loading: "lazy", referrerpolicy: "no-referrer" },
	});
}

export class CatalogDetailModal extends Modal {
	constructor(
		app: App,
		private catalog: Catalog,
		private ex: CatalogExercise,
		private showMedia: boolean,
		private onAdd?: (ex: CatalogExercise) => void,
		private addLabel = "Add exercise"
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("ln-catalog-detail");
		contentEl.createEl("h3", { text: displayName(this.ex) });

		if (this.showMedia) {
			const media = contentEl.createDiv({ cls: "ln-catalog-media" });
			renderMedia(media, this.catalog, this.ex.g, "ln-catalog-gif", `${this.ex.n} animation`);
			media.createDiv({ cls: "ln-catalog-attribution", text: this.catalog.attribution });
		}

		const meta = contentEl.createDiv({ cls: "ln-catalog-meta" });
		const chip = (label: string, value: string) => {
			const c = meta.createDiv({ cls: "ln-catalog-chip" });
			c.createSpan({ cls: "ln-catalog-chip-label", text: label });
			c.createSpan({ text: titleCase(value) });
		};
		chip("Target", this.ex.t);
		chip("Body part", this.ex.c);
		chip("Equipment", this.ex.e);
		if (this.ex.m.length) {
			contentEl.createDiv({
				cls: "ln-catalog-secondary",
				text: `Also works: ${this.ex.m.join(", ")}`,
			});
		}

		if (this.ex.s.length) {
			const ol = contentEl.createEl("ol", { cls: "ln-catalog-steps" });
			for (const step of this.ex.s) ol.createEl("li", { text: step });
		}

		if (this.onAdd) {
			const btn = contentEl.createEl("button", { cls: "mod-cta ln-catalog-add", text: this.addLabel });
			btn.addEventListener("click", () => {
				this.onAdd?.(this.ex);
				this.close();
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/**
 * Browse the exercise catalog: search, filter by body part / equipment,
 * tap a card for the GIF + instructions, then add it.
 */
export class CatalogBrowserModal extends Modal {
	private query: string;
	private category: string | null = null;
	private equipment: string | null = null;
	private shown = PAGE;
	private resultsEl: HTMLElement = null!;
	private chipsEl: HTMLElement = null!;

	constructor(
		app: App,
		private catalog: Catalog,
		private showMedia: boolean,
		private onChoose: (ex: CatalogExercise) => void,
		options: { initialQuery?: string; title?: string; addLabel?: string } = {}
	) {
		super(app);
		this.query = options.initialQuery ?? "";
		this.heading = options.title ?? "Exercise catalog";
		this.addLabel = options.addLabel ?? "Add exercise";
	}

	private heading: string;
	private addLabel: string;

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.modalEl.addClass("ln-catalog-modal");
		contentEl.addClass("ln-catalog");

		contentEl.createEl("h3", { text: this.heading });

		const search = contentEl.createEl("input", {
			cls: "ln-exercise-search",
			attr: { type: "search", placeholder: "Search 1,300+ exercises (e.g. db shoulder press)" },
		});
		search.value = this.query;
		search.addEventListener("input", () => {
			this.query = search.value;
			this.shown = PAGE;
			this.renderResults();
		});

		const facets = catalogFacets(this.catalog.exercises);
		this.chipsEl = contentEl.createDiv({ cls: "ln-catalog-chips" });
		this.renderChips(facets.categories);

		const equip = contentEl.createEl("select", { cls: "dropdown ln-catalog-equipment" });
		equip.createEl("option", { value: "", text: "Any equipment" });
		for (const e of facets.equipment) equip.createEl("option", { value: e, text: titleCase(e) });
		equip.addEventListener("change", () => {
			this.equipment = equip.value || null;
			this.shown = PAGE;
			this.renderResults();
		});

		this.resultsEl = contentEl.createDiv({ cls: "ln-catalog-results" });
		if (this.showMedia) {
			contentEl.createDiv({ cls: "ln-catalog-attribution", text: `Images ${this.catalog.attribution}` });
		}
		this.renderResults();
		window.setTimeout(() => search.focus({ preventScroll: true }), 50);
	}

	private renderChips(categories: string[]): void {
		this.chipsEl.empty();
		for (const c of [null, ...categories]) {
			const chip = this.chipsEl.createEl("button", {
				cls: `ln-catalog-filter${this.category === c ? " is-active" : ""}`,
				text: c ? titleCase(c) : "All",
			});
			chip.addEventListener("click", () => {
				this.category = c;
				this.shown = PAGE;
				this.renderChips(categories);
				this.renderResults();
			});
		}
	}

	private renderResults(): void {
		this.resultsEl.empty();
		const all = searchCatalog(
			this.catalog.exercises,
			{ query: this.query, category: this.category, equipment: this.equipment },
			5000
		);
		if (all.length === 0) {
			this.resultsEl.createDiv({ cls: "ln-empty-state", text: "No matches. Try fewer words." });
			return;
		}
		const grid = this.resultsEl.createDiv({ cls: "ln-catalog-grid" });
		for (const ex of all.slice(0, this.shown)) {
			const card = grid.createDiv({ cls: "ln-catalog-card" });
			if (this.showMedia) renderMedia(card, this.catalog, ex.i, "ln-catalog-thumb", ex.n);
			const info = card.createDiv({ cls: "ln-catalog-card-info" });
			info.createDiv({ cls: "ln-catalog-card-name", text: displayName(ex) });
			info.createDiv({ cls: "ln-catalog-card-sub", text: `${titleCase(ex.t)} · ${ex.e}` });
			card.addEventListener("click", () => {
				new CatalogDetailModal(this.app, this.catalog, ex, this.showMedia, (chosen) => {
					this.onChoose(chosen);
					this.close();
				}, this.addLabel).open();
			});
		}
		if (all.length > this.shown) {
			const more = this.resultsEl.createEl("button", {
				cls: "ln-catalog-more",
				text: `Show more (${all.length - this.shown} left)`,
			});
			more.addEventListener("click", () => {
				this.shown += PAGE;
				this.renderResults();
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
