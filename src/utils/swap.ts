import type { Exercise } from "../types";

/** Whether anything was logged (or is being timed) for this exercise. */
export function hasLoggedData(exercise: Exercise): boolean {
	return (
		exercise.sets.some((s) => s.completed) ||
		!!exercise.duration ||
		exercise.cardioStartedAt !== undefined ||
		exercise.timerClock !== undefined
	);
}

/** Whether switching to an exercise of `fresh`'s type would throw away logged data. */
export function swapLosesData(current: Exercise, fresh: Exercise): boolean {
	return hasLoggedData(current) && (current.exerciseType ?? "weight") !== (fresh.exerciseType ?? "weight");
}

/**
 * Replace `current` with another exercise mid-workout. Anything logged (or a
 * running stopwatch/timer) carries over when both are the same type; otherwise
 * the new exercise starts from `fresh` (its own previous numbers).
 */
export function swapExercise(current: Exercise, fresh: Exercise): Exercise {
	if (!hasLoggedData(current) || swapLosesData(current, fresh)) return fresh;
	return { ...current, name: fresh.name };
}
