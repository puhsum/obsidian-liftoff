import { clockElapsedMs, intervalPositionAt, type IntervalPosition, type RunClock } from "../utils/timer-schedule";

export interface TimerBlockCallbacks {
	onCompleted: () => void;
	onChanged: (workSeconds: number, restSeconds: number, intervals: number) => void;
	/** Persist the run clock (undefined = not running/paused). */
	onRunStateChanged: (clock: RunClock | undefined) => void;
}

type TimerPhase = "idle" | "running" | "paused" | "completed";

/**
 * Interval timer (count-in, then work/rest × intervals).
 * Position is derived from a wall-clock RunClock, never from counted ticks,
 * so it stays correct while Obsidian is backgrounded and survives a reload.
 */
export class TimerBlock {
	private containerEl: HTMLElement;
	private workSeconds: number;
	private restSeconds: number;
	private intervals: number;
	private phase: TimerPhase = "idle";
	private clock: RunClock = { startedAt: null, accumulatedMs: 0 };
	private lastPhaseIndex = -1;
	private intervalId: number | null = null;
	private completed = false;
	private readonly countInSeconds = 10;
	private readonly onVisible = () => this.update();

	constructor(
		parentEl: HTMLElement,
		workSeconds: number,
		restSeconds: number,
		intervals: number,
		initial: { clock?: RunClock; completed?: boolean },
		private callbacks: TimerBlockCallbacks
	) {
		this.workSeconds = workSeconds;
		this.restSeconds = restSeconds;
		this.intervals = intervals;
		this.containerEl = parentEl.createDiv({ cls: "ln-timer-block" });
		activeDocument.addEventListener("visibilitychange", this.onVisible);

		if (initial.completed) {
			this.completed = true;
			this.phase = "completed";
			this.render();
		} else if (initial.clock) {
			this.clock = { ...initial.clock };
			this.phase = this.clock.startedAt !== null ? "running" : "paused";
			this.lastPhaseIndex = this.position().phaseIndex;
			this.render();
			if (this.phase === "running") this.startTicking();
			// It may have finished while we were away.
			this.update();
		} else {
			this.render();
		}
	}

	private position(): IntervalPosition {
		const elapsed = clockElapsedMs(this.clock, Date.now()) / 1000;
		return intervalPositionAt(elapsed, this.countInSeconds, this.workSeconds, this.restSeconds, this.intervals);
	}

	private render(): void {
		this.containerEl.empty();
		this.containerEl.removeClass(
			"ln-timer-block-idle",
			"ln-timer-block-running",
			"ln-timer-block-paused",
			"ln-timer-block-completed",
			"ln-timer-working",
			"ln-timer-resting",
			"ln-timer-countin"
		);
		this.containerEl.addClass(`ln-timer-block-${this.phase}`);

		if (this.phase === "idle") {
			this.renderInputs();
		} else if (this.phase === "running" || this.phase === "paused") {
			const pos = this.position();
			if (this.phase === "running") {
				if (pos.runPhase === "countdown") {
					this.containerEl.addClass("ln-timer-countin");
				} else {
					this.containerEl.addClass(pos.runPhase === "work" ? "ln-timer-working" : "ln-timer-resting");
				}
			}
			this.renderRunning(pos);
		} else {
			this.renderCompleted();
		}
	}

	private renderInputs(): void {
		const labels = this.containerEl.createDiv({ cls: "ln-timer-block-labels" });
		labels.createSpan({ text: "WORK" });
		labels.createSpan({ text: "REST" });
		labels.createSpan({ text: "INTERVALS" });

		const inputs = this.containerEl.createDiv({ cls: "ln-timer-block-inputs" });

		const workInput = inputs.createEl("input", {
			cls: "ln-timer-block-input",
			attr: { type: "number", inputmode: "numeric", value: String(this.workSeconds) },
		});
		inputs.createSpan({ cls: "ln-timer-block-unit", text: "s" });

		const restInput = inputs.createEl("input", {
			cls: "ln-timer-block-input",
			attr: { type: "number", inputmode: "numeric", value: String(this.restSeconds) },
		});
		inputs.createSpan({ cls: "ln-timer-block-unit", text: "s" });

		const intervalsInput = inputs.createEl("input", {
			cls: "ln-timer-block-input ln-timer-block-input-intervals",
			attr: { type: "number", inputmode: "numeric", value: String(this.intervals) },
		});

		workInput.addEventListener("input", () => {
			this.workSeconds = parseInt(workInput.value, 10) || 1;
			this.notifyChanged();
		});
		restInput.addEventListener("input", () => {
			this.restSeconds = parseInt(restInput.value, 10) || 1;
			this.notifyChanged();
		});
		intervalsInput.addEventListener("input", () => {
			this.intervals = parseInt(intervalsInput.value, 10) || 1;
			this.notifyChanged();
		});

		const startBtn = this.containerEl.createEl("button", {
			cls: "ln-timer-block-start-btn",
			text: "Start",
		});
		startBtn.addEventListener("click", () => this.start());
	}

	private renderRunning(pos: IntervalPosition): void {
		const display = this.containerEl.createDiv({ cls: "ln-timer-block-display" });

		if (pos.runPhase === "countdown") {
			display.createDiv({
				cls: "ln-timer-block-phase-label ln-timer-block-phase-countdown",
				text: "GET READY",
			});
			display.createDiv({
				cls: "ln-timer-block-countdown",
				text: String(pos.remaining),
			});
		} else {
			display.createDiv({
				cls: "ln-timer-block-interval-label",
				text: `Interval ${pos.currentInterval}/${this.intervals}`,
			});
			display.createDiv({
				cls: `ln-timer-block-phase-label ln-timer-block-phase-${pos.runPhase}`,
				text: pos.runPhase === "work" ? "WORK" : "REST",
			});
			display.createDiv({
				cls: "ln-timer-block-countdown",
				text: this.formatTime(pos.remaining),
			});
		}

		const btnText = this.phase === "paused" ? "▶  Resume" : "⏸  Pause";
		const btn = this.containerEl.createEl("button", {
			cls: "ln-timer-block-control-btn",
			text: btnText,
		});
		btn.addEventListener("click", () => {
			if (this.phase === "paused") {
				this.resume();
			} else {
				this.pause();
			}
		});
	}

	private renderCompleted(): void {
		const display = this.containerEl.createDiv({ cls: "ln-timer-block-display" });
		display.createDiv({
			cls: "ln-timer-block-done-label",
			text: `✓  ${this.intervals} intervals completed`,
		});

		const resetBtn = this.containerEl.createEl("button", {
			cls: "ln-timer-block-reset-btn",
			text: "Reset",
		});
		resetBtn.addEventListener("click", () => this.reset());
	}

	private start(): void {
		this.clock = { startedAt: Date.now(), accumulatedMs: 0 };
		this.lastPhaseIndex = 0;
		this.phase = "running";
		this.render();
		this.startTicking();
		this.callbacks.onRunStateChanged({ ...this.clock });
	}

	private pause(): void {
		this.stopInterval();
		this.clock = { startedAt: null, accumulatedMs: clockElapsedMs(this.clock, Date.now()) };
		this.phase = "paused";
		this.render();
		this.callbacks.onRunStateChanged({ ...this.clock });
	}

	private resume(): void {
		this.clock = { startedAt: Date.now(), accumulatedMs: this.clock.accumulatedMs };
		this.phase = "running";
		this.render();
		this.startTicking();
		this.callbacks.onRunStateChanged({ ...this.clock });
	}

	private reset(): void {
		this.stopInterval();
		this.completed = false;
		this.clock = { startedAt: null, accumulatedMs: 0 };
		this.phase = "idle";
		this.render();
		this.callbacks.onRunStateChanged(undefined);
	}

	private startTicking(): void {
		this.stopInterval();
		this.intervalId = window.setInterval(() => this.update(), 250);
	}

	/** Re-derive position from the clock; re-render on phase change. */
	private update(): void {
		if (this.phase !== "running") return;
		const pos = this.position();

		if (pos.done) {
			this.stopInterval();
			this.tryVibrate();
			this.completed = true;
			this.phase = "completed";
			this.render();
			this.callbacks.onRunStateChanged(undefined);
			this.callbacks.onCompleted();
			return;
		}

		if (pos.phaseIndex !== this.lastPhaseIndex) {
			// Only buzz for a transition that just happened, not ones missed while away.
			if (pos.phaseIndex === this.lastPhaseIndex + 1) this.tryVibrate();
			this.lastPhaseIndex = pos.phaseIndex;
			this.render();
			return;
		}

		const el = this.containerEl.querySelector(".ln-timer-block-countdown");
		if (el) {
			el.textContent = pos.runPhase === "countdown" ? String(pos.remaining) : this.formatTime(pos.remaining);
		}
	}

	private stopInterval(): void {
		if (this.intervalId !== null) {
			window.clearInterval(this.intervalId);
			this.intervalId = null;
		}
	}

	private tryVibrate(): void {
		if (navigator.vibrate) {
			navigator.vibrate(200);
		}
	}

	private formatTime(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		return `${m}:${String(s).padStart(2, "0")}`;
	}

	private notifyChanged(): void {
		this.callbacks.onChanged(this.workSeconds, this.restSeconds, this.intervals);
	}

	getState(): { workSeconds: number; restSeconds: number; intervals: number; completed: boolean } {
		return {
			workSeconds: this.workSeconds,
			restSeconds: this.restSeconds,
			intervals: this.intervals,
			completed: this.completed,
		};
	}

	getClock(): RunClock | undefined {
		return this.phase === "running" || this.phase === "paused" ? { ...this.clock } : undefined;
	}

	destroy(): void {
		this.stopInterval();
		activeDocument.removeEventListener("visibilitychange", this.onVisible);
		this.containerEl.remove();
	}
}
