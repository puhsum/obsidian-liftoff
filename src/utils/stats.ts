import type { Exercise, ExerciseType, Workout } from "../types";
import { parseDuration } from "./duration";

/** All dates are "YYYY-MM-DD" strings, handled as UTC days to avoid timezone drift. */
const DAY_MS = 86_400_000;

export function dayNumber(date: string): number {
	const [y, m, d] = date.split("-").map((p) => parseInt(p, 10));
	return Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / DAY_MS);
}

export function dayToDate(day: number): string {
	return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Monday-based week start (as a day number). */
export function weekStart(day: number): number {
	// 1970-01-01 was a Thursday → (day + 3) % 7 === 0 on Mondays
	return day - ((day + 3) % 7);
}

/** Seconds of a cardio duration, whether stored as "mm:ss" or as a YAML sexagesimal number. */
export function cardioSeconds(duration: unknown): number {
	if (typeof duration === "number") return Math.max(0, Math.round(duration));
	if (typeof duration === "string") {
		if (duration.includes(":")) return parseDuration(duration);
		const n = Number(duration);
		return isNaN(n) ? 0 : Math.round(n);
	}
	return 0;
}

const LBS_PER_KG = 2.20462;

function toUnit(weight: number, from: "kg" | "lbs", to: "kg" | "lbs"): number {
	if (from === to) return weight;
	return from === "kg" ? weight * LBS_PER_KG : weight / LBS_PER_KG;
}

/** Epley estimated one-rep max. */
export function estimateOneRepMax(weight: number, reps: number): number {
	if (weight <= 0 || reps <= 0) return 0;
	if (reps === 1) return weight;
	return weight * (1 + reps / 30);
}

// ---------------------------------------------------------------------------

export interface ExerciseSession {
	date: string;
	/** heaviest set (in the display unit) */
	topWeight: number;
	topReps: number;
	/** best estimated 1RM across sets */
	est1RM: number;
	maxReps: number;
	/** Σ weight × reps */
	volume: number;
	sets: number;
	/** cardio duration or timer work time, seconds */
	seconds: number;
}

export interface ExerciseStats {
	key: string;
	name: string;
	type: ExerciseType;
	sessions: ExerciseSession[]; // oldest → newest
	/** which number best describes progress for this exercise */
	metric: "est1RM" | "maxReps" | "minutes";
	best: number;
	lastDate: string;
}

export interface DashboardStats {
	totalWorkouts: number;
	thisWeek: number;
	last30Days: number;
	/** consecutive weeks (ending this week or last) with ≥ 1 workout */
	weekStreak: number;
	totalMinutes: number;
	cardioMinutes30d: number;
	/** day number → { workouts, minutes } */
	days: Map<number, { workouts: number; minutes: number; titles: string[] }>;
	/** last `weeks` weeks, oldest first */
	weekly: { weekStart: string; workouts: number; minutes: number }[];
	exercises: ExerciseStats[]; // most-trained first
}

function sessionFor(ex: Exercise, date: string, unit: "kg" | "lbs", workSecondsDefault = 0): ExerciseSession {
	const s: ExerciseSession = {
		date, topWeight: 0, topReps: 0, est1RM: 0, maxReps: 0, volume: 0, sets: 0, seconds: 0,
	};
	if (ex.exerciseType === "cardio") {
		s.seconds = cardioSeconds(ex.duration);
		return s;
	}
	if (ex.exerciseType === "timer") {
		s.sets = ex.intervals ?? 0;
		s.seconds = (ex.intervals ?? 0) * (ex.workSeconds ?? workSecondsDefault);
		return s;
	}
	for (const set of ex.sets) {
		const w = toUnit(set.weight, set.unit, unit);
		s.sets++;
		s.volume += w * set.reps;
		s.maxReps = Math.max(s.maxReps, set.reps);
		s.est1RM = Math.max(s.est1RM, estimateOneRepMax(w, set.reps));
		if (w > s.topWeight || (w === s.topWeight && set.reps > s.topReps)) {
			s.topWeight = w;
			s.topReps = set.reps;
		}
	}
	return s;
}

export function computeStats(
	workouts: Workout[],
	today: string,
	unit: "kg" | "lbs",
	weeks = 12
): DashboardStats {
	const todayDay = dayNumber(today);
	const thisWeek = weekStart(todayDay);
	const sorted = [...workouts].sort((a, b) => a.date.localeCompare(b.date));

	const days = new Map<number, { workouts: number; minutes: number; titles: string[] }>();
	const exMap = new Map<string, ExerciseStats>();
	let totalMinutes = 0;
	let cardioSeconds30 = 0;
	let last30Days = 0;

	for (const w of sorted) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date)) continue;
		const day = dayNumber(w.date);
		const minutes = w.duration ?? 0;
		totalMinutes += minutes;
		const cell = days.get(day) ?? { workouts: 0, minutes: 0, titles: [] };
		cell.workouts++;
		cell.minutes += minutes;
		cell.titles.push(w.template ?? "Workout");
		days.set(day, cell);
		if (day > todayDay - 30 && day <= todayDay) last30Days++;

		for (const ex of w.exercises) {
			const key = ex.name.trim().toLowerCase();
			const type: ExerciseType = ex.exerciseType ?? "weight";
			let st = exMap.get(key);
			if (!st) {
				st = { key, name: ex.name, type, sessions: [], metric: "est1RM", best: 0, lastDate: w.date };
				exMap.set(key, st);
			}
			st.name = ex.name; // most recent spelling wins
			st.type = type;
			st.lastDate = w.date;
			const session = sessionFor(ex, w.date, unit);
			st.sessions.push(session);
			if (type === "cardio" && day > todayDay - 30 && day <= todayDay) cardioSeconds30 += session.seconds;
		}
	}

	const exercises = [...exMap.values()];
	for (const st of exercises) {
		if (st.type === "cardio" || st.type === "timer") {
			st.metric = "minutes";
			st.best = Math.max(0, ...st.sessions.map((s) => s.seconds / 60));
		} else if (st.sessions.every((s) => s.topWeight === 0)) {
			st.metric = "maxReps";
			st.best = Math.max(0, ...st.sessions.map((s) => s.maxReps));
		} else {
			st.metric = "est1RM";
			st.best = Math.max(0, ...st.sessions.map((s) => s.est1RM));
		}
	}
	exercises.sort((a, b) => b.sessions.length - a.sessions.length || b.lastDate.localeCompare(a.lastDate));

	// Weekly buckets
	const weekly: DashboardStats["weekly"] = [];
	for (let i = weeks - 1; i >= 0; i--) {
		const start = thisWeek - i * 7;
		let count = 0;
		let mins = 0;
		for (let d = start; d < start + 7; d++) {
			const c = days.get(d);
			if (c) {
				count += c.workouts;
				mins += c.minutes;
			}
		}
		weekly.push({ weekStart: dayToDate(start), workouts: count, minutes: mins });
	}

	// Week streak: this week counts if it has a workout; otherwise start from last week.
	const hasWorkoutInWeek = (start: number) => {
		for (let d = start; d < start + 7; d++) if (days.has(d)) return true;
		return false;
	};
	let streak = 0;
	let cursor = hasWorkoutInWeek(thisWeek) ? thisWeek : thisWeek - 7;
	while (hasWorkoutInWeek(cursor)) {
		streak++;
		cursor -= 7;
	}

	let thisWeekCount = 0;
	for (let d = thisWeek; d <= todayDay; d++) thisWeekCount += days.get(d)?.workouts ?? 0;

	return {
		totalWorkouts: sorted.length,
		thisWeek: thisWeekCount,
		last30Days,
		weekStreak: streak,
		totalMinutes,
		cardioMinutes30d: Math.round(cardioSeconds30 / 60),
		days,
		weekly,
		exercises,
	};
}

/** 0–4 intensity bucket for the heatmap (by minutes; a logged workout is never 0). */
export function heatLevel(cell: { workouts: number; minutes: number } | undefined): number {
	if (!cell || cell.workouts === 0) return 0;
	const m = cell.minutes;
	if (m >= 75) return 4;
	if (m >= 45) return 3;
	if (m >= 20) return 2;
	return 1;
}
