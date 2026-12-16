import type { RunClock } from "./utils/timer-schedule";

export type ExerciseType = "weight" | "timer" | "cardio";

export interface WorkoutSet {
	weight: number;
	reps: number;
	unit: "kg" | "lbs";
	completed: boolean;
}

export interface Exercise {
	name: string;
	exerciseType?: ExerciseType;
	sets: WorkoutSet[];
	// Timer-specific (only used when exerciseType === "timer")
	workSeconds?: number;
	restSeconds?: number;
	intervals?: number;
	// Cardio-specific (only used when exerciseType === "cardio")
	duration?: string; // "mm:ss"
	// Live run state, only kept in the active workout (never written to workout notes).
	cardioStartedAt?: number; // epoch ms while the cardio stopwatch is running
	timerClock?: RunClock; // interval timer running/paused clock
}

export interface Workout {
	type: "workout";
	template: string | null;
	date: string; // YYYY-MM-DD
	start: string; // HH:mm
	end: string | null; // HH:mm
	duration: number | null; // minutes
	exercises: Exercise[];
}

export interface TemplateExercise {
	name: string;
	targetSets: number;
	exerciseType?: ExerciseType;
}

export interface WorkoutTemplate {
	type: "workout-template";
	name: string;
	exercises: TemplateExercise[];
}

export interface ActiveWorkout {
	workout: Workout;
	startTimeMs: number;
	/** Rest timer between sets, if one is running. */
	rest?: { startMs: number; exerciseIndex: number } | null;
}

export interface ExerciseLibraryEntry {
	name: string;
	exerciseType?: ExerciseType;
	notes?: string;
	/** id in the exercise catalog (catalog.json), for the GIF + instructions */
	catalogId?: string;
}

export interface LiftOffSettings {
	workoutFolder: string;
	templateFolder: string;
	weightUnit: "kg" | "lbs";
	restTimerPresets: number[]; // seconds
	defaultRestDuration: number; // seconds
	defaultWorkDuration: number; // seconds, for timer exercises
	defaultRestIntervalDuration: number; // seconds, for timer exercises
	exerciseLibrary: ExerciseLibraryEntry[];
	/** show exercise GIFs/thumbnails (loaded from the dataset's GitHub repo) */
	showExerciseMedia: boolean;
}

export const DEFAULT_SETTINGS: LiftOffSettings = {
	workoutFolder: "Workouts",
	templateFolder: "Workout Templates",
	weightUnit: "kg",
	restTimerPresets: [30, 60, 90, 120],
	defaultRestDuration: 90,
	defaultWorkDuration: 40,
	defaultRestIntervalDuration: 20,
	exerciseLibrary: [],
	showExerciseMedia: true,
};
