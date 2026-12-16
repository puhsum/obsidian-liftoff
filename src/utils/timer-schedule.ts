/**
 * Wall-clock helpers for timers.
 *
 * Timers must never count ticks: on mobile, Obsidian is paused (or killed) when
 * you switch apps, so setInterval stops firing. Instead every timer stores the
 * moment it started and derives what to show from Date.now().
 */

export type IntervalRunPhase = "countdown" | "work" | "rest";

export interface IntervalPosition {
	done: boolean;
	runPhase: IntervalRunPhase;
	/** 1-based interval number */
	currentInterval: number;
	/** whole seconds left in the current phase */
	remaining: number;
	/** index of the current phase in the full schedule (changes on every transition) */
	phaseIndex: number;
}

/** Persisted run state of a pausable wall-clock timer. */
export interface RunClock {
	/** epoch ms when the current running stretch began; null while paused */
	startedAt: number | null;
	/** ms accumulated in earlier running stretches (before pauses) */
	accumulatedMs: number;
}

export function clockElapsedMs(clock: RunClock, now: number): number {
	const running = clock.startedAt !== null ? Math.max(0, now - clock.startedAt) : 0;
	return clock.accumulatedMs + running;
}

export function elapsedSecondsSince(startedAt: number, now: number): number {
	return Math.max(0, Math.floor((now - startedAt) / 1000));
}

/**
 * Where an interval timer is after `elapsedSeconds` of running time.
 * Schedule: count-in, then (work, rest) × intervals.
 */
export function intervalPositionAt(
	elapsedSeconds: number,
	countInSeconds: number,
	workSeconds: number,
	restSeconds: number,
	intervals: number
): IntervalPosition {
	const segments: { phase: IntervalRunPhase; length: number; interval: number }[] = [];
	if (countInSeconds > 0) segments.push({ phase: "countdown", length: countInSeconds, interval: 1 });
	for (let i = 1; i <= intervals; i++) {
		segments.push({ phase: "work", length: Math.max(1, workSeconds), interval: i });
		segments.push({ phase: "rest", length: Math.max(1, restSeconds), interval: i });
	}

	let t = Math.max(0, Math.floor(elapsedSeconds));
	for (let i = 0; i < segments.length; i++) {
		const seg = segments[i]!;
		if (t < seg.length) {
			return {
				done: false,
				runPhase: seg.phase,
				currentInterval: seg.interval,
				remaining: seg.length - t,
				phaseIndex: i,
			};
		}
		t -= seg.length;
	}
	return {
		done: true,
		runPhase: "rest",
		currentInterval: intervals,
		remaining: 0,
		phaseIndex: segments.length,
	};
}
