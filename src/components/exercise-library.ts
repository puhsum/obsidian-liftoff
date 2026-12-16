import { App, FuzzySuggestModal, Modal, Notice } from "obsidian";
import type { ExerciseLibraryEntry, ExerciseType } from "../types";
import { ConfirmModal } from "./modals";
import { findDuplicateSuggestions } from "../utils/merge";
import type { CatalogExercise } from "../utils/catalog";

export interface CatalogHandlers {
	pick: (query: string, onPick: (ex: CatalogExercise) => void) => void;
	show: (catalogId: string) => void;
}

export interface MergeHandlers {
	preview: (fromNames: string[], to: string) => Promise<{ workouts: number; templates: number }>;
	run: (fromNames: string[], to: string) => Promise<{ workouts: number; templates: number }>;
}

class PickExerciseModal extends FuzzySuggestModal<string> {
	constructor(app: App, private names: string[], placeholder: string, private onPick: (name: string) => void) {
		super(app);
		this.setPlaceholder(placeholder);
	}
	getItems(): string[] {
		return this.names;
	}
	getItemText(item: string): string {
		return item;
	}
	onChooseItem(item: string): void {
		this.onPick(item);
	}
}

export class ExerciseLibraryModal extends Modal {
	private library: ExerciseLibraryEntry[];
	private onSave: (library: ExerciseLibraryEntry[]) => void;
	private listEl: HTMLElement = null!;
	private dupesEl: HTMLElement = null!;
	private showDupes = false;
	private dismissedPairs = new Set<string>();
	private editingIndex: number | null = null;

	constructor(
		app: App,
		library: ExerciseLibraryEntry[],
		onSave: (library: ExerciseLibraryEntry[]) => void,
		private merge?: MergeHandlers,
		private catalog?: CatalogHandlers
	) {
		super(app);
		this.library = library.map((e) => ({ ...e }));
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("ln-exercise-library");

		const header = contentEl.createDiv({ cls: "ln-el-header" });
		header.createEl("h3", { text: "Exercise library" });
		if (this.merge) {
			const dupesBtn = header.createEl("button", { cls: "ln-el-dupes-btn", text: "Find duplicates" });
			dupesBtn.addEventListener("click", () => {
				this.showDupes = !this.showDupes;
				this.renderDupes();
			});
		}

		this.dupesEl = contentEl.createDiv({ cls: "ln-el-dupes" });
		this.listEl = contentEl.createDiv({ cls: "ln-el-list" });
		this.renderList();
	}

	private renderDupes(): void {
		this.dupesEl.empty();
		if (!this.showDupes) return;

		const pairKey = (a: string, b: string) => [a, b].sort().join("\u0000");
		const suggestions = findDuplicateSuggestions(this.library.map((e) => e.name)).filter(
			(s) => !this.dismissedPairs.has(pairKey(s.a, s.b))
		);

		if (suggestions.length === 0) {
			this.dupesEl.createDiv({ cls: "ln-empty-state", text: "No likely duplicates found." });
			return;
		}
		this.dupesEl.createDiv({
			cls: "ln-el-dupes-hint",
			text: "Possible duplicates. Tap the name to keep; the other is merged into it.",
		});
		for (const s of suggestions) {
			const row = this.dupesEl.createDiv({ cls: "ln-el-dupe-row" });
			const keepA = row.createEl("button", { cls: "ln-el-dupe-keep", text: s.a });
			row.createSpan({ cls: "ln-el-dupe-or", text: "or" });
			const keepB = row.createEl("button", { cls: "ln-el-dupe-keep", text: s.b });
			const dismiss = row.createEl("button", {
				cls: "ln-el-action-btn",
				text: "\u00D7",
				attr: { "aria-label": "Not a duplicate" },
			});
			keepA.addEventListener("click", () => void this.confirmMerge(s.b, s.a));
			keepB.addEventListener("click", () => void this.confirmMerge(s.a, s.b));
			dismiss.addEventListener("click", () => {
				this.dismissedPairs.add(pairKey(s.a, s.b));
				this.renderDupes();
			});
		}
	}

	private async confirmMerge(from: string, to: string): Promise<void> {
		if (!this.merge || from.toLowerCase() === to.toLowerCase()) return;
		const preview = await this.merge.preview([from], to);
		const ok = await new ConfirmModal(
			this.app,
			`Merge "${from}" into "${to}"?\n\n` +
				`Renames it in ${preview.workouts} workout note${preview.workouts === 1 ? "" : "s"} and ` +
				`${preview.templates} template${preview.templates === 1 ? "" : "s"}, then removes "${from}" ` +
				`from the library. This can't be undone from LiftOff.`
		).openAndWait();
		if (!ok) return;

		const result = await this.merge.run([from], to);

		const fromEntry = this.library.find((e) => e.name === from);
		const toEntry = this.library.find((e) => e.name === to);
		if (fromEntry && toEntry && !toEntry.notes && fromEntry.notes) toEntry.notes = fromEntry.notes;
		this.library = this.library.filter((e) => e.name !== from);
		this.editingIndex = null;
		this.save();
		this.renderDupes();
		this.renderList();
		new Notice(`Merged "${from}" into "${to}" (${result.workouts} workouts, ${result.templates} templates).`);
	}

	private renderList(): void {
		this.listEl.empty();

		if (this.library.length === 0) {
			this.listEl.createDiv({
				cls: "ln-empty-state",
				text: "No exercises yet. They\u2019ll appear here as you use them.",
			});
			return;
		}

		const sorted = this.library
			.map((e, i) => ({ entry: e, index: i }))
			.sort((a, b) => a.entry.name.localeCompare(b.entry.name));

		for (const { entry, index } of sorted) {
			if (this.editingIndex === index) {
				this.renderEditRow(entry, index);
			} else {
				this.renderRow(entry, index);
			}
		}
	}

	private renderRow(entry: ExerciseLibraryEntry, index: number): void {
		const row = this.listEl.createDiv({ cls: "ln-el-row" });

		const info = row.createDiv({ cls: "ln-el-info" });
		const nameRow = info.createDiv({ cls: "ln-el-name-row" });

		if (entry.exerciseType === "timer") {
			nameRow.createSpan({ cls: "ln-el-type-badge", text: "\u23F1" });
		} else if (entry.exerciseType === "cardio") {
			nameRow.createSpan({ cls: "ln-el-type-badge", text: "\uD83C\uDFC3" });
		}
		nameRow.createSpan({ cls: "ln-el-name", text: entry.name });
		if (entry.catalogId && this.catalog) {
			const guide = nameRow.createEl("button", {
				cls: "ln-el-guide-btn",
				text: "\u25B6",
				attr: { "aria-label": "Show animation and instructions" },
			});
			guide.addEventListener("click", () => this.catalog?.show(entry.catalogId!));
		}

		if (entry.notes) {
			info.createDiv({ cls: "ln-el-notes-preview", text: entry.notes });
		}

		const actions = row.createDiv({ cls: "ln-el-actions" });

		if (this.merge) {
			const mergeBtn = actions.createEl("button", {
				cls: "ln-el-action-btn",
				text: "\u21C4",
				attr: { "aria-label": "Merge into another exercise" },
			});
			mergeBtn.addEventListener("click", () => {
				const others = this.library.map((e) => e.name).filter((n) => n !== entry.name);
				new PickExerciseModal(this.app, others, `Merge "${entry.name}" into\u2026`, (target) => {
					void this.confirmMerge(entry.name, target);
				}).open();
			});
		}

		const editBtn = actions.createEl("button", {
			cls: "ln-el-action-btn",
			text: "\u270E",
		});
		editBtn.addEventListener("click", () => {
			this.editingIndex = index;
			this.renderList();
		});

		const deleteBtn = actions.createEl("button", {
			cls: "ln-el-action-btn ln-el-delete-btn",
			text: "\u00D7",
		});
		deleteBtn.addEventListener("click", () => {
			void (async () => {
				const confirmed = await new ConfirmModal(
					this.app,
					`Delete "${entry.name}"?`
				).openAndWait();
				if (confirmed) {
					this.library.splice(index, 1);
					this.editingIndex = null;
					this.save();
					this.renderList();
				}
			})();
		});
	}

	private renderEditRow(entry: ExerciseLibraryEntry, index: number): void {
		const row = this.listEl.createDiv({ cls: "ln-el-row ln-el-row-editing" });

		// Name input
		row.createDiv({ cls: "ln-el-edit-label", text: "Name" });
		const nameInput = row.createEl("input", {
			cls: "ln-el-edit-input",
			attr: { type: "text", value: entry.name },
		});

		// Type toggle
		const typeRow = row.createDiv({ cls: "ln-el-type-row" });
		typeRow.createSpan({ cls: "ln-el-edit-label", text: "Type" });
		const typeToggle = typeRow.createDiv({ cls: "ln-el-type-toggle" });

		const weightBtn = typeToggle.createEl("button", {
			cls: `ln-el-type-btn ${!entry.exerciseType || entry.exerciseType === "weight" ? "ln-el-type-btn-active" : ""}`,
			text: "Weight",
		});
		const timerBtn = typeToggle.createEl("button", {
			cls: `ln-el-type-btn ${entry.exerciseType === "timer" ? "ln-el-type-btn-active" : ""}`,
			text: "Timer",
		});
		const cardioBtn = typeToggle.createEl("button", {
			cls: `ln-el-type-btn ${entry.exerciseType === "cardio" ? "ln-el-type-btn-active" : ""}`,
			text: "Cardio",
		});

		let currentType: ExerciseType = entry.exerciseType ?? "weight";
		const setActive = (btn: HTMLElement) => {
			[weightBtn, timerBtn, cardioBtn].forEach((b) => b.removeClass("ln-el-type-btn-active"));
			btn.addClass("ln-el-type-btn-active");
		};
		weightBtn.addEventListener("click", () => { currentType = "weight"; setActive(weightBtn); });
		timerBtn.addEventListener("click", () => { currentType = "timer"; setActive(timerBtn); });
		cardioBtn.addEventListener("click", () => { currentType = "cardio"; setActive(cardioBtn); });

		// Catalog link (GIF + instructions)
		let catalogId = entry.catalogId;
		if (this.catalog) {
			const linkRow = row.createDiv({ cls: "ln-el-type-row" });
			linkRow.createSpan({ cls: "ln-el-edit-label", text: "Catalog" });
			const linkBtn = linkRow.createEl("button", {
				cls: "ln-el-type-btn",
				text: catalogId ? "Linked \u2713 (change)" : "Link to catalog exercise",
			});
			linkBtn.addEventListener("click", () => {
				this.catalog?.pick(nameInput.value.trim() || entry.name, (ex) => {
					catalogId = ex.id;
					linkBtn.setText("Linked \u2713 (change)");
				});
			});
		}

		// Notes
		row.createDiv({ cls: "ln-el-edit-label", text: "Notes" });
		const notesInput = row.createEl("textarea", {
			cls: "ln-el-edit-textarea",
			attr: { placeholder: "E.g. Use narrow grip, keep core tight", rows: "2" },
		});
		notesInput.value = entry.notes ?? "";

		// Save / Cancel buttons
		const btnRow = row.createDiv({ cls: "ln-el-edit-buttons" });

		const cancelBtn = btnRow.createEl("button", {
			cls: "ln-el-edit-cancel",
			text: "Cancel",
		});
		cancelBtn.addEventListener("click", () => {
			this.editingIndex = null;
			this.renderList();
		});

		const saveBtn = btnRow.createEl("button", {
			cls: "ln-el-edit-save",
			text: "Save",
		});
		saveBtn.addEventListener("click", () => {
			const newName = nameInput.value.trim();
			if (!newName) return;
			entry.name = newName;
			entry.exerciseType = currentType === "weight" ? undefined : currentType;
			entry.notes = notesInput.value.trim() || undefined;
			entry.catalogId = catalogId;
			this.editingIndex = null;
			this.save();
			this.renderList();
		});

		window.activeWindow.setTimeout(() => nameInput.focus(), 50);
	}

	private save(): void {
		this.onSave([...this.library]);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
