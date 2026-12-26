import { ItemView, WorkspaceLeaf, Notice } from "obsidian";
import type LiftOffPlugin from "../main";
import type { ActiveWorkout, Workout, Exercise, ExerciseType } from "../types";
import type { WorkoutTemplate } from "../types";
import { ExerciseCard } from "../components/exercise-card";
import { closePopover } from "../components/popover";
import { ExercisePickerModal } from "../components/exercise-picker";
import { ConfirmModal } from "../components/modals";
import { TimerModal } from "./timer-view";
import { findLastSetsForExercise } from "../utils/history";
import { moveItem, moveTarget, remapIndex, type Move } from "../utils/reorder";
import { hasLoggedData, swapExercise, swapLosesData } from "../utils/swap";

export const WORKOUT_VIEW_TYPE = "liftoff-workout";

export class WorkoutView extends ItemView {
	private plugin: LiftOffPlugin;
	private workout: Workout;
	private exerciseCards: ExerciseCard[] = [];
	private startTime: Date;
	private timerIntervalId: number | null = null;
	private restTimerIntervalId: number | null = null;
	private restStartTime: number | null = null;
	private restTimerEl: HTMLElement | null = null;
	private activeRestExerciseIndex: number | null = null;
	private recentWorkouts: Workout[] = [];
	private initialized = false;

	constructor(leaf: WorkspaceLeaf, plugin: LiftOffPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.startTime = new Date();
		this.workout = this.createEmptyWorkout();
	}

	getViewType(): string {
		return WORKOUT_VIEW_TYPE;
	}

	getDisplayText(): string {
		return "Liftoff - workout";
	}

	getIcon(): string {
		return "dumbbell";
	}

	private createEmptyWorkout(): Workout {
		const now = new Date();
		return {
			type: "workout",
			template: null,
			date: now.toISOString().split("T")[0]!,
			start: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
			end: null,
			duration: null,
			exercises: [],
		};
	}

	private lookupExerciseType(name: string): ExerciseType {
		const entry = this.plugin.settings.exerciseLibrary.find(
			(e) => e.name.toLowerCase() === name.toLowerCase()
		);
		return entry?.exerciseType ?? "weight";
	}

	startFromTemplate(template: WorkoutTemplate): void {
		this.initialized = true;
		this.workout = this.createEmptyWorkout();
		this.workout.template = template.name;
		this.workout.exercises = template.exercises.map((te) => {
			const exerciseType = te.exerciseType ?? this.lookupExerciseType(te.name);
			if (exerciseType === "timer") {
				return {
					name: te.name,
					exerciseType: "timer" as const,
					sets: [],
					workSeconds: this.plugin.settings.defaultWorkDuration,
					restSeconds: this.plugin.settings.defaultRestIntervalDuration,
					intervals: te.targetSets,
				};
			}
			if (exerciseType === "cardio") {
				return {
					name: te.name,
					exerciseType: "cardio" as const,
					sets: [],
				};
			}
			return {
				name: te.name,
				exerciseType: exerciseType,
				sets: Array.from({ length: te.targetSets }, () => ({
					weight: 0,
					reps: 0,
					unit: this.plugin.settings.weightUnit,
					completed: false,
				})),
			};
		});
		this.startTime = new Date();
		this.loadRecentWorkouts();
		this.autoFillFromHistory();
		this.renderWorkout();
		void this.persistState();
	}

	startEmpty(): void {
		this.initialized = true;
		this.workout = this.createEmptyWorkout();
		this.startTime = new Date();
		this.loadRecentWorkouts();
		this.renderWorkout();
		void this.persistState();
	}

	resume(active: ActiveWorkout): void {
		this.initialized = true;
		this.workout = active.workout;
		this.startTime = new Date(active.startTimeMs);
		this.loadRecentWorkouts();
		this.renderWorkout();
		if (active.rest && this.exerciseCards[active.rest.exerciseIndex]) {
			this.startRestTimerAt(active.rest.exerciseIndex, active.rest.startMs);
		}
	}

	private loadRecentWorkouts(): void {
		const recentMeta = this.plugin.workoutStore.getRecentWorkouts(20);
		const workouts: Workout[] = [];
		for (const meta of recentMeta) {
			const w = this.plugin.workoutStore.parseWorkoutFile(meta.path);
			if (w) workouts.push(w);
		}
		this.recentWorkouts = workouts;
	}

	private autoFillFromHistory(): void {
		for (const exercise of this.workout.exercises) {
			const lastData = findLastSetsForExercise(this.recentWorkouts, exercise.name);
			if (!lastData) continue;

			if (exercise.exerciseType === "timer") {
				if (lastData.workSeconds !== undefined) exercise.workSeconds = lastData.workSeconds;
				if (lastData.restSeconds !== undefined) exercise.restSeconds = lastData.restSeconds;
				if (lastData.intervals !== undefined) exercise.intervals = lastData.intervals;
			} else if (exercise.exerciseType === "cardio") {
				// Cardio always starts a fresh stopwatch; history is shown as a reference label only
			} else {
				for (let i = 0; i < exercise.sets.length; i++) {
					const prev = lastData.sets[i];
					if (prev) {
						exercise.sets[i]!.weight = prev.weight;
						exercise.sets[i]!.reps = prev.reps;
						exercise.sets[i]!.unit = prev.unit;
					}
				}
			}
		}
	}

	onOpen(): Promise<void> {
		// If not freshly started via startEmpty/startFromTemplate,
		// this is a workspace restoration — resume the saved active workout if any,
		// otherwise redirect to home.
		window.setTimeout(() => {
			if (this.initialized) return;
			const active = this.plugin.activeWorkout;
			if (active) {
				this.resume(active);
			} else {
				void this.plugin.showHomeView();
			}
		}, 100);
		return Promise.resolve();
	}

	private collectWorkout(): Workout {
		if (this.exerciseCards.length === 0) return this.workout;
		return {
			...this.workout,
			exercises: this.exerciseCards.map((c) => c.getExercise()),
		};
	}

	private async persistState(): Promise<void> {
		if (!this.initialized) return;
		const rest =
			this.restStartTime !== null && this.activeRestExerciseIndex !== null
				? { startMs: this.restStartTime, exerciseIndex: this.activeRestExerciseIndex }
				: null;
		await this.plugin.persistActiveWorkout(this.collectWorkout(), this.startTime.getTime(), rest);
	}

	private renderWorkout(): void {
		const container = this.containerEl.children[1] as HTMLElement;
		// Stop the old cards' timers/listeners before rebuilding (state lives on the exercise objects).
		for (const card of this.exerciseCards) card.destroy();
		container.empty();
		container.addClass("ln-workout-view");
		this.exerciseCards = [];

		// Header
		const header = container.createDiv({ cls: "ln-workout-header" });
		header.createSpan({
			cls: "ln-workout-title",
			text: this.workout.template ?? "Workout",
		});

		const headerRight = header.createDiv({ cls: "ln-workout-header-right" });
		const elapsedEl = headerRight.createSpan({ cls: "ln-workout-elapsed" });
		this.startElapsedTimer(elapsedEl);

		const timerBtn = headerRight.createEl("button", {
			cls: "ln-timer-icon-btn",
			text: "\u23F1",
		});
		timerBtn.addEventListener("click", () => {
			new TimerModal(this.app, this.plugin.settings).open();
		});

		// Rest timer element \u2014 detached; mounts next to whichever card just completed a set
		this.restTimerEl = createDiv({ cls: "ln-rest-timer ln-rest-timer-hidden" });
		this.restTimerEl.createSpan({ cls: "ln-rest-timer-label", text: "Rest" });
		this.restTimerEl.createSpan({ cls: "ln-rest-timer-value", text: "0:00" });
		const dismissBtn = this.restTimerEl.createEl("button", {
			cls: "ln-rest-timer-dismiss",
			text: "\u00D7",
		});
		dismissBtn.addEventListener("click", () => {
			this.stopRestTimer();
			void this.persistState();
		});

		// Exercise cards
		const exercisesEl = container.createDiv({ cls: "ln-exercises" });
		for (let i = 0; i < this.workout.exercises.length; i++) {
			const exercise = this.workout.exercises[i]!;
			const lastData = findLastSetsForExercise(this.recentWorkouts, exercise.name);
			const cardIndex = i;
			const card = new ExerciseCard(
				exercisesEl,
				exercise,
				lastData,
				this.plugin.settings,
				{
					onExerciseChanged: () => {
						void this.persistState();
					},
					onSetCompleted: () => {
						this.startRestTimerAt(cardIndex);
						void this.persistState();
					},
					onTypeChangeRequested: (newType) => {
						void this.changeExerciseType(cardIndex, newType);
					},
					onShowGuide: (catalogId) => {
						void this.plugin.showExerciseGuide(catalogId);
					},
					onMoveRequested: (move) => {
						this.moveExercise(cardIndex, move);
					},
					onChangeRequested: () => {
						this.openChangePicker(cardIndex);
					},
					onRemoveRequested: () => {
						void this.removeExercise(cardIndex);
					},
					canMove: { up: cardIndex > 0, down: cardIndex < this.workout.exercises.length - 1 },
				}
			);
			this.exerciseCards.push(card);
		}

		// If a rest timer was active before re-render, re-mount it under the same card
		// (the element was just recreated hidden, so show it and refresh its value right away)
		if (this.activeRestExerciseIndex !== null && this.restTimerIntervalId !== null && this.restStartTime !== null) {
			this.mountRestTimerAt(this.activeRestExerciseIndex);
			this.restTimerEl.removeClass("ln-rest-timer-hidden");
			const valueEl = this.restTimerEl.querySelector(".ln-rest-timer-value");
			if (valueEl) valueEl.textContent = this.formatElapsed(this.restStartTime);
		}

		// Bottom actions
		const actionsEl = container.createDiv({ cls: "ln-workout-actions" });

		const addExBtn = actionsEl.createEl("button", {
			cls: "ln-add-exercise-btn",
			text: "+ add exercise",
		});
		addExBtn.addEventListener("click", () => {
			this.openExercisePicker();
		});

		const finishBtn = actionsEl.createEl("button", {
			cls: "ln-finish-btn",
			text: "Finish workout",
		});
		finishBtn.addEventListener("click", () => {
			void this.finishWorkout();
		});
	}

	private startElapsedTimer(el: HTMLElement): void {
		if (this.timerIntervalId !== null) {
			window.clearInterval(this.timerIntervalId);
		}
		const update = () => {
			const elapsed = Math.floor((Date.now() - this.startTime.getTime()) / 1000);
			const m = Math.floor(elapsed / 60);
			const s = elapsed % 60;
			el.textContent = `${m}:${String(s).padStart(2, "0")}`;
		};
		update();
		this.timerIntervalId = window.setInterval(update, 1000);
		this.register(() => {
			if (this.timerIntervalId !== null) {
				window.clearInterval(this.timerIntervalId);
			}
		});
	}

	private startRestTimerAt(exerciseIndex: number, startMs: number = Date.now()): void {
		if (this.restTimerIntervalId !== null) {
			window.clearInterval(this.restTimerIntervalId);
		}

		this.restStartTime = startMs;
		this.activeRestExerciseIndex = exerciseIndex;

		this.mountRestTimerAt(exerciseIndex);

		if (this.restTimerEl) {
			this.restTimerEl.removeClass("ln-rest-timer-hidden");
			const valueEl = this.restTimerEl.querySelector(".ln-rest-timer-value") as HTMLElement;
			if (valueEl) valueEl.textContent = this.formatElapsed(startMs);
		}

		this.restTimerIntervalId = window.setInterval(() => {
			if (!this.restStartTime || !this.restTimerEl) return;
			const elapsed = Math.floor((Date.now() - this.restStartTime) / 1000);
			const m = Math.floor(elapsed / 60);
			const s = elapsed % 60;
			const valueEl = this.restTimerEl.querySelector(".ln-rest-timer-value") as HTMLElement;
			if (valueEl) valueEl.textContent = `${m}:${String(s).padStart(2, "0")}`;
		}, 1000);
	}

	private formatElapsed(sinceMs: number): string {
		const elapsed = Math.max(0, Math.floor((Date.now() - sinceMs) / 1000));
		return `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
	}

	private mountRestTimerAt(exerciseIndex: number): void {
		if (!this.restTimerEl) return;
		const card = this.exerciseCards[exerciseIndex];
		if (!card) return;
		card.getRootEl().insertAdjacentElement("afterend", this.restTimerEl);
	}

	private stopRestTimer(): void {
		if (this.restTimerIntervalId !== null) {
			window.clearInterval(this.restTimerIntervalId);
			this.restTimerIntervalId = null;
		}
		this.restStartTime = null;
		this.activeRestExerciseIndex = null;
		if (this.restTimerEl) {
			this.restTimerEl.addClass("ln-rest-timer-hidden");
			this.restTimerEl.remove();
		}
	}

	private openExercisePicker(): void {
		this.pickExercise("Add exercise", (name, type) => this.addExercise(name, type));
	}

	/** Pick a different exercise to put in place of the one at `index`. */
	private openChangePicker(index: number): void {
		const current = this.workout.exercises[index];
		if (!current) return;
		this.pickExercise(`Change "${current.name}" to`, (name, type) => {
			void this.changeExercise(index, name, type);
		});
	}

	private pickExercise(title: string, onPick: (name: string, exerciseType: ExerciseType) => void): void {
		const recentNames = this.recentWorkouts
			.flatMap((w) => w.exercises.map((e) => e.name))
			.filter((name, i, arr) => arr.indexOf(name) === i)
			.slice(0, 10);

		new ExercisePickerModal(
			this.app,
			this.plugin.settings.exerciseLibrary,
			recentNames,
			onPick,
			(query) => {
				void this.plugin.browseCatalog(onPick, query);
			},
			title
		).open();
	}

	/**
	 * Switch an exercise in the current workout to another type (e.g. "Hill walk"
	 * logged as weight → cardio). Also updates the library and any templates, so it
	 * sticks for next time. Past workout notes are left untouched.
	 */
	private async changeExerciseType(index: number, newType: ExerciseType): Promise<void> {
		const current = this.exerciseCards[index]?.getExercise();
		if (!current) return;

		const hasData =
			current.sets.some((s) => s.completed) || !!current.duration || current.cardioStartedAt !== undefined;
		if (hasData) {
			const ok = await new ConfirmModal(
				this.app,
				`Change "${current.name}" to ${newType}? What you logged for it in this workout will be cleared.`
			).openAndWait();
			if (!ok) return;
		}

		this.workout.exercises = this.exerciseCards.map((c) => c.getExercise());
		this.workout.exercises[index] = this.buildExercise(current.name, newType);
		if (this.activeRestExerciseIndex === index) this.stopRestTimer();

		await this.plugin.setExerciseType(current.name, newType);
		this.renderWorkout();
		void this.persistState();
		new Notice(`"${current.name}" is now ${newType}.`);
	}

	/** Reorder an exercise mid-workout; logged sets, running timers and the rest timer move with it. */
	private moveExercise(index: number, move: Move): void {
		const count = this.exerciseCards.length;
		const to = moveTarget(index, count, move);
		if (to === index) return;

		// Capture live state (sets, running stopwatches) before rebuilding the cards.
		this.workout.exercises = moveItem(
			this.exerciseCards.map((c) => c.getExercise()),
			index,
			to
		);
		if (this.activeRestExerciseIndex !== null) {
			this.activeRestExerciseIndex = remapIndex(this.activeRestExerciseIndex, index, to);
		}
		this.renderWorkout();
		this.exerciseCards[to]?.getRootEl().scrollIntoView({ block: "nearest", behavior: "smooth" });
		void this.persistState();
	}

	/**
	 * Swap the exercise at `index` for another one, in place (e.g. "Run" → "Hill walk").
	 * Logged data and running timers carry over when both are the same type.
	 */
	private async changeExercise(index: number, name: string, exerciseType: ExerciseType): Promise<void> {
		const current = this.exerciseCards[index]?.getExercise();
		if (!current || current.name === name) return;

		const fresh = this.buildExercise(name, exerciseType);
		const losesData = swapLosesData(current, fresh);
		if (losesData) {
			const ok = await new ConfirmModal(
				this.app,
				`Change "${current.name}" to "${name}" (${exerciseType})? What you logged for "${current.name}" in this workout will be cleared.`
			).openAndWait();
			if (!ok) return;
		}

		this.ensureInLibrary(name, exerciseType);
		// Capture live state (sets, running stopwatches) before rebuilding the cards.
		this.workout.exercises = this.exerciseCards.map((c) => c.getExercise());
		this.workout.exercises[index] = swapExercise(this.workout.exercises[index]!, fresh);
		if (losesData && this.activeRestExerciseIndex === index) this.stopRestTimer();
		this.renderWorkout();
		void this.persistState();
	}

	/** Take an exercise out of this workout (it stays in the library). Asks first if something was logged. */
	private async removeExercise(index: number): Promise<void> {
		const current = this.exerciseCards[index]?.getExercise();
		if (!current) return;

		if (hasLoggedData(current)) {
			const ok = await new ConfirmModal(
				this.app,
				`Remove "${current.name}" from this workout? What you logged for it will be lost.`
			).openAndWait();
			if (!ok) return;
		}

		// Capture live state (sets, running stopwatches) before rebuilding the cards.
		this.workout.exercises = this.exerciseCards.map((c) => c.getExercise()).filter((_, i) => i !== index);
		if (this.activeRestExerciseIndex === index) {
			this.stopRestTimer();
		} else if (this.activeRestExerciseIndex !== null && this.activeRestExerciseIndex > index) {
			this.activeRestExerciseIndex--;
		}
		this.renderWorkout();
		void this.persistState();
	}

	private ensureInLibrary(name: string, exerciseType: ExerciseType): void {
		const existing = this.plugin.settings.exerciseLibrary.find((e) => e.name === name);
		if (!existing) {
			this.plugin.settings.exerciseLibrary.push({
				name,
				exerciseType: exerciseType === "weight" ? undefined : exerciseType,
			});
			void this.plugin.saveSettings();
		} else if (!existing.exerciseType && (exerciseType === "timer" || exerciseType === "cardio")) {
			existing.exerciseType = exerciseType;
			void this.plugin.saveSettings();
		}
	}

	private addExercise(name: string, exerciseType: ExerciseType): void {
		this.ensureInLibrary(name, exerciseType);
		this.workout.exercises.push(this.buildExercise(name, exerciseType));
		this.renderWorkout();
		void this.persistState();
	}

	private buildExercise(name: string, exerciseType: ExerciseType): Exercise {
		const lastData = findLastSetsForExercise(this.recentWorkouts, name);

		let newExercise: Exercise;
		if (exerciseType === "timer") {
			newExercise = {
				name,
				exerciseType,
				sets: [],
				workSeconds: lastData?.workSeconds ?? this.plugin.settings.defaultWorkDuration,
				restSeconds: lastData?.restSeconds ?? this.plugin.settings.defaultRestIntervalDuration,
				intervals: lastData?.intervals ?? 5,
			};
		} else if (exerciseType === "cardio") {
			newExercise = {
				name,
				exerciseType,
				sets: [],
			};
		} else {
			newExercise = {
				name,
				exerciseType,
				sets: [
					{
						weight: 0,
						reps: 0,
						unit: this.plugin.settings.weightUnit,
						completed: false,
					},
				],
			};
			if (lastData && lastData.sets.length > 0) {
				newExercise.sets = lastData.sets.map((s) => ({
					...s,
					completed: false,
				}));
			}
		}
		return newExercise;
	}

	private async finishWorkout(): Promise<void> {
		const confirmed = await new ConfirmModal(this.app, "Finish and save this workout?").openAndWait();
		if (!confirmed) return;

		this.workout.exercises = this.exerciseCards.map((c) => c.getExercise());

		this.workout.exercises = this.workout.exercises.filter((e) => {
			if (e.exerciseType === "cardio") return !!e.duration;
			return e.sets.some((s) => s.completed);
		});

		if (this.workout.exercises.length === 0) {
			new Notice("No completed sets to save.");
			return;
		}

		const now = new Date();
		this.workout.end = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
		this.workout.duration = Math.round((now.getTime() - this.startTime.getTime()) / 60000);

		for (const exercise of this.workout.exercises) {
			exercise.sets = exercise.sets.filter((s) => s.completed);
		}

		try {
			await this.plugin.workoutStore.saveWorkout(this.workout);
			await this.plugin.clearActiveWorkout();
			new Notice("Workout saved!");
			void this.plugin.showHomeView();
		} catch (e) {
			new Notice(`Error saving workout: ${String(e)}`);
		}
	}

	onClose(): Promise<void> {
		closePopover();
		for (const card of this.exerciseCards) card.destroy();
		this.exerciseCards = [];
		if (this.timerIntervalId !== null) {
			window.clearInterval(this.timerIntervalId);
		}
		this.stopRestTimer();
		return Promise.resolve();
	}
}
