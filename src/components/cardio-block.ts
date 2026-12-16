import { formatDuration, parseDuration } from "../utils/duration";
import { elapsedSecondsSince } from "../utils/timer-schedule";

export interface CardioBlockCallbacks {
	onChanged: (duration: string | undefined) => void;
	/** Called with the start timestamp when the stopwatch starts, undefined when it stops. */
	onRunStateChanged: (startedAt: number | undefined) => void;
}

type CardioPhase = "idle" | "running" | "stopped";

/**
 * Count-up stopwatch. Elapsed time is always derived from `startedAt` (wall clock),
 * and `startedAt` is persisted with the active workout, so the stopwatch keeps
 * going while Obsidian is in the background or even after it is restarted.
 */
export class CardioBlock {
	private containerEl: HTMLElement;
	private elapsedSeconds: number = 0;
	private startedAt: number | null = null;
	private phase: CardioPhase = "idle";
	private intervalId: number | null = null;
	private displayEl: HTMLElement | null = null;
	private readonly onVisible = () => this.updateDisplay();

	constructor(
		parentEl: HTMLElement,
		existingDuration: string | undefined,
		startedAt: number | undefined,
		private callbacks: CardioBlockCallbacks
	) {
		if (startedAt !== undefined) {
			this.startedAt = startedAt;
			this.phase = "running";
		} else if (existingDuration) {
			this.elapsedSeconds = parseDuration(existingDuration);
			this.phase = "stopped";
		}
		this.containerEl = parentEl.createDiv({ cls: "ln-cardio-block" });
		activeDocument.addEventListener("visibilitychange", this.onVisible);
		this.render();
	}

	private currentSeconds(): number {
		if (this.phase === "running" && this.startedAt !== null) {
			return elapsedSecondsSince(this.startedAt, Date.now());
		}
		return this.elapsedSeconds;
	}

	private render(): void {
		this.stopInterval();
		this.containerEl.empty();
		this.containerEl.removeClass("ln-cardio-idle", "ln-cardio-running", "ln-cardio-stopped");
		this.containerEl.addClass(`ln-cardio-${this.phase}`);
		this.displayEl = null;

		if (this.phase === "idle") {
			this.displayEl = this.containerEl.createDiv({
				cls: "ln-cardio-display",
				text: "0:00",
			});
			const startBtn = this.containerEl.createEl("button", {
				cls: "ln-cardio-btn ln-cardio-start-btn",
				text: "Start",
			});
			startBtn.addEventListener("click", () => this.start());
		} else if (this.phase === "running") {
			this.displayEl = this.containerEl.createDiv({
				cls: "ln-cardio-display ln-cardio-display-running",
				text: formatDuration(this.currentSeconds()),
			});
			const stopBtn = this.containerEl.createEl("button", {
				cls: "ln-cardio-btn ln-cardio-stop-btn",
				text: "Stop",
			});
			stopBtn.addEventListener("click", () => this.stop());
			this.intervalId = window.setInterval(() => this.updateDisplay(), 500);
		} else {
			// stopped — editable input pre-filled with elapsed time
			const input = this.containerEl.createEl("input", {
				cls: "ln-cardio-input",
				attr: {
					type: "text",
					value: formatDuration(this.elapsedSeconds),
					placeholder: "mm:ss",
				},
			});
			input.addEventListener("blur", () => {
				const parsed = parseDuration(input.value.trim());
				if (parsed > 0) {
					this.elapsedSeconds = parsed;
					input.value = formatDuration(parsed);
					this.callbacks.onChanged(formatDuration(parsed));
				} else {
					input.value = formatDuration(this.elapsedSeconds);
				}
			});
			const resetBtn = this.containerEl.createEl("button", {
				cls: "ln-cardio-btn ln-cardio-reset-btn",
				text: "Reset",
			});
			resetBtn.addEventListener("click", () => this.reset());
		}
	}

	private updateDisplay(): void {
		if (this.phase === "running" && this.displayEl) {
			this.displayEl.textContent = formatDuration(this.currentSeconds());
		}
	}

	private start(): void {
		this.startedAt = Date.now();
		this.elapsedSeconds = 0;
		this.phase = "running";
		this.render();
		this.callbacks.onRunStateChanged(this.startedAt);
	}

	private stop(): void {
		this.elapsedSeconds = this.currentSeconds();
		this.startedAt = null;
		this.phase = "stopped";
		this.render();
		this.callbacks.onRunStateChanged(undefined);
		this.callbacks.onChanged(formatDuration(this.elapsedSeconds));
	}

	private reset(): void {
		this.elapsedSeconds = 0;
		this.startedAt = null;
		this.phase = "idle";
		this.render();
		this.callbacks.onChanged(undefined);
	}

	private stopInterval(): void {
		if (this.intervalId !== null) {
			window.clearInterval(this.intervalId);
			this.intervalId = null;
		}
	}

	getDuration(): string | undefined {
		// idle = never started, treat as no result
		if (this.phase === "idle") return undefined;
		// running or stopped: return elapsed time (even if 0:00 from an instant stop)
		return formatDuration(this.currentSeconds());
	}

	getStartedAt(): number | undefined {
		return this.phase === "running" && this.startedAt !== null ? this.startedAt : undefined;
	}

	destroy(): void {
		this.stopInterval();
		activeDocument.removeEventListener("visibilitychange", this.onVisible);
		this.containerEl.remove();
	}
}
