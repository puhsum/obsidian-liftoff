import { showPopover, type PopoverItem } from "./popover";
import type { Exercise, ExerciseType, WorkoutSet, LiftOffSettings } from "../types";
import type { LastExerciseData } from "../utils/history";
import { SetRow } from "./set-row";
import { TimerBlock } from "./timer-block";
import { CardioBlock } from "./cardio-block";

export interface ExerciseCardCallbacks {
	onExerciseChanged: (exercise: Exercise) => void;
	onSetCompleted?: (set: WorkoutSet) => void;
	onTypeChangeRequested?: (newType: ExerciseType) => void;
	/** Reorder within the workout; `canMove` says which directions are possible. */
	onMoveRequested?: (move: ExerciseMove) => void;
	canMove?: { up: boolean; down: boolean };
	/** Switch to a different exercise (picked the wrong one). */
	onChangeRequested?: () => void;
	/** Take the exercise out of the current workout. */
	onRemoveRequested?: () => void;
	onShowGuide?: (catalogId: string) => void;
}

export type ExerciseMove = "up" | "down" | "top" | "bottom";

export const EXERCISE_TYPE_NAMES: Record<ExerciseType, string> = {
	weight: "Weight",
	timer: "Timer",
	cardio: "Cardio",
};

/** Lucide icon names (Obsidian's built-in icon set). */
export const EXERCISE_TYPE_ICONS: Record<ExerciseType, string> = {
	weight: "dumbbell",
	timer: "timer",
	cardio: "footprints",
};


interface SetRowLike {
	getSet(): WorkoutSet;
	destroy(): void;
}

export class ExerciseCard {
	private containerEl: HTMLElement;
	private setsContainerEl: HTMLElement;
	private setRows: SetRowLike[] = [];
	private timerBlock: TimerBlock | null = null;
	private cardioBlock: CardioBlock | null = null;
	private expanded: boolean;

	constructor(
		parentEl: HTMLElement,
		private exercise: Exercise,
		private lastData: LastExerciseData | null,
		private settings: LiftOffSettings,
		private callbacks: ExerciseCardCallbacks
	) {
		this.expanded = true;
		this.containerEl = parentEl.createDiv({ cls: "ln-exercise-card" });
		this.setsContainerEl = null!;
		this.render();
	}

	private get isTimer(): boolean {
		return this.exercise.exerciseType === "timer";
	}

	private get isCardio(): boolean {
		return this.exercise.exerciseType === "cardio";
	}

	private render(): void {
		// Tear down live widgets first so their intervals/listeners don't leak.
		this.syncLiveState();
		this.timerBlock?.destroy();
		this.cardioBlock?.destroy();
		this.containerEl.empty();
		this.setRows = [];
		this.timerBlock = null;
		this.cardioBlock = null;

		// Header
		const header = this.containerEl.createDiv({ cls: "ln-exercise-header" });
		header.createSpan({
			cls: "ln-exercise-name",
			text: this.exercise.name,
		});

		const headerRight = header.createDiv({ cls: "ln-exercise-header-right" });
		const linked = this.settings.exerciseLibrary.find(
			(e) => e.name.toLowerCase() === this.exercise.name.toLowerCase()
		)?.catalogId;
		if (linked && this.callbacks.onShowGuide) {
			const guideBtn = headerRight.createEl("button", {
				cls: "ln-exercise-type-btn",
				text: "\u25B6",
				attr: { "aria-label": "How to do this exercise" },
			});
			guideBtn.addEventListener("click", (evt) => {
				evt.stopPropagation();
				this.callbacks.onShowGuide?.(linked);
			});
		}
		if (
			this.callbacks.onChangeRequested ||
			this.callbacks.onTypeChangeRequested ||
			this.callbacks.onMoveRequested ||
			this.callbacks.onRemoveRequested
		) {
			const typeBtn = headerRight.createEl("button", {
				cls: "ln-exercise-type-btn",
				text: "⋯",
				attr: { "aria-label": "Exercise options" },
			});
			typeBtn.addEventListener("click", (evt) => {
				evt.stopPropagation();
				const current: ExerciseType = this.exercise.exerciseType ?? "weight";
				const items: PopoverItem[] = [];
				const onMove = this.callbacks.onMoveRequested;
				const can = this.callbacks.canMove ?? { up: true, down: true };
				const onChange = this.callbacks.onChangeRequested;
				if (onChange) items.push({ label: "Change exercise", icon: "pencil", onClick: onChange });
				if (onMove && (can.up || can.down)) {
					if (items.length) items.push("separator");
					const moves: [ExerciseMove, string, string, boolean][] = [
						["up", "Move up", "arrow-up", can.up],
						["down", "Move down", "arrow-down", can.down],
						["top", "Move to top", "chevrons-up", can.up],
						["bottom", "Move to bottom", "chevrons-down", can.down],
					];
					for (const [move, label, icon, enabled] of moves) {
						if (enabled) items.push({ label, icon, onClick: () => onMove(move) });
					}
				}
				const onType = this.callbacks.onTypeChangeRequested;
				if (onType) {
					if (items.length) items.push("separator");
					items.push({ heading: "Type" });
					for (const t of ["weight", "timer", "cardio"] as ExerciseType[]) {
						items.push({
							label: EXERCISE_TYPE_NAMES[t],
							icon: EXERCISE_TYPE_ICONS[t],
							checked: t === current,
							onClick: () => {
								if (t !== current) onType(t);
							},
						});
					}
				}
				const onRemove = this.callbacks.onRemoveRequested;
				if (onRemove) {
					if (items.length) items.push("separator");
					items.push({ label: "Remove exercise", icon: "x", danger: true, onClick: onRemove });
				}
				showPopover(typeBtn, items);
			});
		}
		if (this.lastData) {
			headerRight.createSpan({
				cls: "ln-exercise-last-date",
				text: `Last: ${this.lastData.date}`,
			});
		}

		if (this.isTimer) {
			headerRight.createSpan({
				cls: "ln-exercise-set-count",
				text: `\u23F1 ${this.exercise.intervals ?? this.settings.defaultWorkDuration}`,
			});
		} else if (this.isCardio) {
			headerRight.createSpan({
				cls: "ln-exercise-set-count",
				text: this.exercise.duration ? `\uD83C\uDFC3 ${this.exercise.duration}` : "\uD83C\uDFC3",
			});
		} else {
			const completedCount = this.exercise.sets.filter((s) => s.completed).length;
			headerRight.createSpan({
				cls: "ln-exercise-set-count",
				text: `${completedCount}/${this.exercise.sets.length}`,
			});
		}

		// Exercise notes
		const libraryEntry = this.settings.exerciseLibrary.find(
			(e) => e.name.toLowerCase() === this.exercise.name.toLowerCase()
		);
		if (libraryEntry?.notes) {
			this.containerEl.createDiv({
				cls: "ln-exercise-notes",
				text: libraryEntry.notes,
			});
		}

		// Toggle expand/collapse on header tap
		header.addEventListener("click", () => {
			this.expanded = !this.expanded;
			this.render();
		});

		if (!this.expanded) {
			this.containerEl.addClass("ln-exercise-collapsed");
			return;
		}

		if (this.isTimer) {
			this.renderTimer();
		} else if (this.isCardio) {
			this.renderCardio();
		} else {
			this.renderWeightSets();
		}
	}

	private renderTimer(): void {
		// Previous hint
		if (this.lastData && this.lastData.workSeconds !== undefined) {
			const w = this.formatTime(this.lastData.workSeconds);
			const r = this.formatTime(this.lastData.restSeconds ?? 0);
			const n = this.lastData.intervals ?? 0;
			this.containerEl.createDiv({
				cls: "ln-exercise-previous",
				text: `Previous: ${w} / ${r} \u00D7 ${n}`,
			});
		}

		const workSec = this.exercise.workSeconds ?? this.settings.defaultWorkDuration;
		const restSec = this.exercise.restSeconds ?? this.settings.defaultRestIntervalDuration;
		const intervals = this.exercise.intervals ?? 5;

		this.timerBlock = new TimerBlock(
			this.containerEl,
			workSec,
			restSec,
			intervals,
			{
				clock: this.exercise.timerClock,
				completed: this.exercise.sets.some((s) => s.completed),
			},
			{
				onRunStateChanged: (clock) => {
					this.exercise.timerClock = clock;
					this.callbacks.onExerciseChanged(this.exercise);
				},
				onCompleted: () => {
					this.callbacks.onSetCompleted?.({
						weight: 0, reps: 0, unit: this.settings.weightUnit, completed: true,
					});
				},
				onChanged: (w, r, n) => {
					this.exercise.workSeconds = w;
					this.exercise.restSeconds = r;
					this.exercise.intervals = n;
					this.callbacks.onExerciseChanged(this.exercise);
				},
			}
		);
	}

	private renderCardio(): void {
		if (this.lastData?.lastDuration) {
			this.containerEl.createDiv({
				cls: "ln-exercise-previous",
				text: `Previous: ${this.lastData.lastDuration}`,
			});
		}

		this.cardioBlock = new CardioBlock(
			this.containerEl,
			this.exercise.duration,
			this.exercise.cardioStartedAt,
			{
				onRunStateChanged: (startedAt) => {
					this.exercise.cardioStartedAt = startedAt;
					this.callbacks.onExerciseChanged(this.exercise);
				},
				onChanged: (duration) => {
					this.exercise.duration = duration;
					this.callbacks.onExerciseChanged(this.exercise);
				},
			}
		);
	}

	private renderWeightSets(): void {
		// Column headers
		const colHeaders = this.containerEl.createDiv({ cls: "ln-set-row ln-set-header" });
		colHeaders.createSpan({ cls: "ln-set-number", text: "SET" });
		colHeaders.createSpan({ cls: "ln-set-input", text: this.settings.weightUnit.toUpperCase() });
		colHeaders.createSpan({ cls: "ln-set-input", text: "REPS" });
		colHeaders.createSpan({ cls: "ln-set-check", text: "" });
		colHeaders.createSpan({ cls: "ln-set-remove", text: "" });

		// Previous hint
		if (this.lastData && this.lastData.sets.length > 0) {
			const lastSet = this.lastData.sets[this.lastData.sets.length - 1]!;
			this.containerEl.createDiv({
				cls: "ln-exercise-previous",
				text: `Previous: ${lastSet.weight} x ${lastSet.reps}`,
			});
		}

		// Sets container
		this.setsContainerEl = this.containerEl.createDiv({ cls: "ln-sets-container" });
		this.renderSets();

		// Add Set button
		const addSetBtn = this.containerEl.createDiv({
			cls: "ln-add-set-btn",
			text: "+ Add Set",
		});
		addSetBtn.addEventListener("click", () => {
			const lastSet = this.exercise.sets[this.exercise.sets.length - 1];
			const newSet: WorkoutSet = {
				weight: lastSet?.weight ?? 0,
				reps: 0,
				unit: this.settings.weightUnit,
				completed: false,
			};
			this.exercise.sets.push(newSet);
			this.render();
			this.callbacks.onExerciseChanged(this.exercise);
		});
	}

	private renderSets(): void {
		this.setsContainerEl.empty();
		this.setRows = [];

		for (let i = 0; i < this.exercise.sets.length; i++) {
			const set = this.exercise.sets[i]!;
			const previousSet = this.lastData?.sets[i];
			const hint = previousSet
				? `${previousSet.weight} x ${previousSet.reps}`
				: null;

			const row = new SetRow(
				this.setsContainerEl,
				i + 1,
				set,
				hint,
				{
					onSetChanged: (updatedSet) => {
						this.exercise.sets[i] = updatedSet;
						this.callbacks.onExerciseChanged(this.exercise);
					},
					onSetCompleted: (updatedSet) => {
						this.exercise.sets[i] = updatedSet;
						this.callbacks.onExerciseChanged(this.exercise);
						if (updatedSet.completed) {
							this.callbacks.onSetCompleted?.(updatedSet);
						}
					},
					onSetRemoved: () => {
						this.exercise.sets.splice(i, 1);
						this.render();
						this.callbacks.onExerciseChanged(this.exercise);
					},
				}
			);
			this.setRows.push(row);
		}
	}

	private formatTime(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		return `${m}:${String(s).padStart(2, "0")}`;
	}

	expand(): void {
		this.expanded = true;
		this.render();
	}

	collapse(): void {
		this.expanded = false;
		this.render();
	}

	getRootEl(): HTMLElement {
		return this.containerEl;
	}

	/** Copy live widget state back onto the exercise (before re-render / persist). */
	private syncLiveState(): void {
		if (this.timerBlock) {
			const state = this.timerBlock.getState();
			this.exercise.workSeconds = state.workSeconds;
			this.exercise.restSeconds = state.restSeconds;
			this.exercise.intervals = state.intervals;
			this.exercise.timerClock = this.timerBlock.getClock();
			this.exercise.sets = state.completed
				? Array.from({ length: state.intervals }, () => ({
					weight: 0, reps: 0, unit: this.settings.weightUnit, completed: true,
				}))
				: [];
		}
		if (this.cardioBlock) {
			this.exercise.cardioStartedAt = this.cardioBlock.getStartedAt();
		}
		// Weight sets need no sync: SetRow callbacks write every change into exercise.sets.
	}

	getExercise(): Exercise {
		this.syncLiveState();
		if (this.isTimer) {
			return {
				name: this.exercise.name,
				exerciseType: "timer",
				workSeconds: this.exercise.workSeconds,
				restSeconds: this.exercise.restSeconds,
				intervals: this.exercise.intervals,
				sets: this.exercise.sets,
				timerClock: this.exercise.timerClock,
			};
		}
		if (this.isCardio) {
			return {
				name: this.exercise.name,
				exerciseType: "cardio",
				sets: [],
				duration: this.cardioBlock?.getDuration() ?? this.exercise.duration,
				cardioStartedAt: this.exercise.cardioStartedAt,
			};
		}
		return {
			name: this.exercise.name,
			exerciseType: this.exercise.exerciseType,
			sets: this.exercise.sets.map((s) => ({ ...s })),
		};
	}

	destroy(): void {
		this.timerBlock?.destroy();
		this.cardioBlock?.destroy();
		this.containerEl.remove();
	}
}
