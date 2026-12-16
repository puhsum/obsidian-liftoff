import { App, Modal } from "obsidian";
import type { WorkoutTemplate, ExerciseLibraryEntry, ExerciseType } from "../types";
import { EXERCISE_TYPE_ICONS, EXERCISE_TYPE_NAMES } from "./exercise-card";
import { closePopover, showPopover, type PopoverItem } from "./popover";
import { moveItem, moveTarget, type Move } from "../utils/reorder";
import { ExercisePickerModal } from "./exercise-picker";

export class TemplateEditorModal extends Modal {
	private template: WorkoutTemplate;
	private library: ExerciseLibraryEntry[];
	private recentNames: string[];
	private onSave: (template: WorkoutTemplate) => void;
	private listEl: HTMLElement = null!;

	constructor(
		app: App,
		template: WorkoutTemplate,
		library: ExerciseLibraryEntry[],
		recentNames: string[],
		onSave: (template: WorkoutTemplate) => void,
		private browseCatalog?: (query: string, onChosen: (name: string, type: ExerciseType) => void) => void
	) {
		super(app);
		this.template = {
			...template,
			exercises: template.exercises.map((e) => ({ ...e })),
		};
		this.library = library;
		this.recentNames = recentNames;
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("ln-template-editor");

		contentEl.createEl("h3", { text: this.template.name });

		this.listEl = contentEl.createDiv({ cls: "ln-te-exercises" });
		this.renderExercises();

		const addBtn = contentEl.createEl("button", {
			cls: "ln-te-add-btn",
			text: "+ add exercise",
		});
		addBtn.addEventListener("click", () => {
			new ExercisePickerModal(
				this.app,
				this.library,
				this.recentNames,
				(name, exerciseType) => {
					this.addToTemplate(name, exerciseType);
				},
				this.browseCatalog
					? (query) => this.browseCatalog?.(query, (name, type) => this.addToTemplate(name, type))
					: undefined
			).open();
		});

		const saveBtn = contentEl.createEl("button", {
			cls: "ln-te-save-btn",
			text: "Save template",
		});
		saveBtn.addEventListener("click", () => {
			this.onSave(this.template);
			this.close();
		});
	}

	private addToTemplate(name: string, exerciseType: ExerciseType): void {
		this.template.exercises.push({
			name,
			targetSets: 3,
			exerciseType: exerciseType === "weight" ? undefined : exerciseType,
		});
		this.renderExercises();
	}

	private renderExercises(): void {
		this.listEl.empty();

		if (this.template.exercises.length === 0) {
			this.listEl.createDiv({
				cls: "ln-empty-state",
				text: "No exercises yet. Add some!",
			});
			return;
		}

		for (let i = 0; i < this.template.exercises.length; i++) {
			const ex = this.template.exercises[i]!;
			const isTimer = ex.exerciseType === "timer";
			const isCardio = ex.exerciseType === "cardio";
			const row = this.listEl.createDiv({ cls: "ln-te-exercise-row" });

			// Tap the icon to change the type (weight / timer / cardio)
			const typeBtn = row.createEl("button", {
				cls: "ln-te-type-btn",
				text: isTimer ? "\u23F1" : isCardio ? "\uD83C\uDFC3" : "\uD83C\uDFCB",
				attr: { "aria-label": "Change exercise type" },
			});
			typeBtn.addEventListener("click", (evt) => {
				evt.stopPropagation();
				const items: PopoverItem[] = [{ heading: "Type" }];
				for (const t of ["weight", "timer", "cardio"] as ExerciseType[]) {
					items.push({
						label: EXERCISE_TYPE_NAMES[t],
						icon: EXERCISE_TYPE_ICONS[t],
						checked: (ex.exerciseType ?? "weight") === t,
						onClick: () => {
							ex.exerciseType = t === "weight" ? undefined : t;
							this.renderExercises();
						},
					});
				}
				showPopover(typeBtn, items);
			});
			const nameEl = row.createSpan({ cls: "ln-te-exercise-name", text: ex.name });
			const count = this.template.exercises.length;
			if (count > 1) {
				nameEl.addClass("ln-te-movable");
				nameEl.setAttr("aria-label", "Reorder");
				nameEl.addEventListener("click", (evt) => {
					evt.stopPropagation();
					const items: PopoverItem[] = [];
					const moves: [Move, string, string, boolean][] = [
						["up", "Move up", "arrow-up", i > 0],
						["down", "Move down", "arrow-down", i < count - 1],
						["top", "Move to top", "chevrons-up", i > 0],
						["bottom", "Move to bottom", "chevrons-down", i < count - 1],
					];
					for (const [move, label, icon, enabled] of moves) {
						if (!enabled) continue;
						items.push({
							label,
							icon,
							onClick: () => {
								this.template.exercises = moveItem(this.template.exercises, i, moveTarget(i, count, move));
								this.renderExercises();
							},
						});
					}
					showPopover(nameEl, items);
				});
			}

			const controls = row.createDiv({ cls: "ln-te-exercise-controls" });

			if (isCardio) {
				controls.createSpan({ cls: "ln-te-sets-label", text: "stopwatch" });
			} else {
				const minusBtn = controls.createEl("button", {
					cls: "ln-te-sets-btn",
					text: "\u2212",
				});
				const setsLabel = controls.createSpan({
					cls: "ln-te-sets-label",
					text: `${ex.targetSets} ${isTimer ? "intervals" : "sets"}`,
				});
				const plusBtn = controls.createEl("button", {
					cls: "ln-te-sets-btn",
					text: "+",
				});

				minusBtn.addEventListener("click", () => {
					if (ex.targetSets > 1) {
						ex.targetSets--;
						setsLabel.textContent = `${ex.targetSets} ${isTimer ? "intervals" : "sets"}`;
					}
				});
				plusBtn.addEventListener("click", () => {
					if (ex.targetSets < 20) {
						ex.targetSets++;
						setsLabel.textContent = `${ex.targetSets} ${isTimer ? "intervals" : "sets"}`;
					}
				});
			}

			const removeBtn = controls.createEl("button", {
				cls: "ln-te-remove-btn",
				text: "\u00D7",
			});
			removeBtn.addEventListener("click", () => {
				this.template.exercises.splice(i, 1);
				this.renderExercises();
			});
		}
	}

	onClose(): void {
		closePopover();
		this.contentEl.empty();
	}
}
