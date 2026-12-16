import { describe, it, expect } from "vitest";
import { cardioSeconds, computeStats, dayNumber, estimateOneRepMax, heatLevel, weekStart, dayToDate } from "../../src/utils/stats";
import type { Workout } from "../../src/types";

const w = (date: string, duration: number, exercises: Workout["exercises"], template: string | null = null): Workout => ({
	type: "workout", template, date, start: "18:00", end: null, duration, exercises,
});

describe("date helpers", () => {
	it("finds Monday week starts", () => {
		// 2026-12-16 is a Wednesday
		expect(dayToDate(weekStart(dayNumber("2026-12-16")))).toBe("2026-12-14");
		expect(dayToDate(weekStart(dayNumber("2026-12-14")))).toBe("2026-12-14");
		expect(dayToDate(weekStart(dayNumber("2026-12-20")))).toBe("2026-12-14");
	});
});

describe("cardioSeconds", () => {
	it("reads mm:ss strings and sexagesimal numbers", () => {
		expect(cardioSeconds("5:05")).toBe(305);
		expect(cardioSeconds(305)).toBe(305);
		expect(cardioSeconds(undefined)).toBe(0);
	});
});

describe("estimateOneRepMax", () => {
	it("uses Epley", () => {
		expect(estimateOneRepMax(100, 1)).toBe(100);
		expect(estimateOneRepMax(60, 10)).toBeCloseTo(80);
		expect(estimateOneRepMax(0, 10)).toBe(0);
	});
});

describe("computeStats", () => {
	const workouts: Workout[] = [
		w("2026-12-16", 40, [
			{ name: "Bench press", sets: [{ weight: 60, reps: 8, unit: "kg", completed: true }, { weight: 65, reps: 5, unit: "kg", completed: true }] },
			{ name: "run", exerciseType: "cardio", sets: [], duration: "10:00" },
		], "Push"),
		w("2026-12-14", 20, [{ name: "Pull-ups", sets: [{ weight: 0, reps: 6, unit: "kg", completed: true }] }]),
		w("2026-12-09", 50, [{ name: "bench press", sets: [{ weight: 135, reps: 5, unit: "lbs", completed: true }] }]),
		w("2026-11-25", 30, [{ name: "Pull-ups", sets: [{ weight: 0, reps: 8, unit: "kg", completed: true }] }]),
	];
	const s = computeStats(workouts, "2026-12-16", "kg", 4);

	it("counts workouts", () => {
		expect(s.totalWorkouts).toBe(4);
		expect(s.thisWeek).toBe(2);
		expect(s.last30Days).toBe(4);
		expect(s.totalMinutes).toBe(140);
		expect(s.cardioMinutes30d).toBe(10);
	});

	it("counts the week streak, allowing a gap only at the current week", () => {
		// weeks of Dec 14 and Dec 7 have workouts, Nov 30 does not
		expect(s.weekStreak).toBe(2);
		expect(computeStats(workouts, "2026-12-23", "kg").weekStreak).toBe(2);
		expect(computeStats(workouts, "2026-12-30", "kg").weekStreak).toBe(0);
	});

	it("builds weekly buckets oldest first", () => {
		expect(s.weekly.map((x) => x.weekStart)).toEqual(["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]);
		expect(s.weekly.map((x) => x.workouts)).toEqual([1, 0, 1, 2]);
	});

	it("groups exercises case-insensitively and converts units", () => {
		const bench = s.exercises.find((e) => e.key === "bench press")!;
		expect(bench.sessions).toHaveLength(2);
		expect(bench.name).toBe("Bench press");
		expect(bench.metric).toBe("est1RM");
		expect(bench.sessions[0]!.topWeight).toBeCloseTo(61.2, 1); // 135 lbs
		expect(bench.best).toBeCloseTo(60 * (1 + 8 / 30)); // 60×8 beats 65×5
	});

	it("uses max reps for bodyweight and minutes for cardio", () => {
		expect(s.exercises.find((e) => e.key === "pull-ups")).toMatchObject({ metric: "maxReps", best: 8 });
		expect(s.exercises.find((e) => e.key === "run")).toMatchObject({ metric: "minutes", best: 10 });
	});

	it("buckets heat levels", () => {
		expect(heatLevel(undefined)).toBe(0);
		expect(heatLevel({ workouts: 1, minutes: 0 })).toBe(1);
		expect(heatLevel({ workouts: 1, minutes: 50 })).toBe(3);
	});
});
