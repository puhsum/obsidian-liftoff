import { describe, it, expect } from "vitest";
import { swapExercise, swapLosesData } from "../../src/utils/swap";
import type { Exercise } from "../../src/types";

const set = (weight: number, completed: boolean) => ({ weight, reps: 8, unit: "kg" as const, completed });
const hillWalk: Exercise = { name: "Hill walk", exerciseType: "cardio", sets: [] };
const bench: Exercise = { name: "Bench", exerciseType: "weight", sets: [set(60, false)] };

describe("swapExercise", () => {
	it("keeps a running stopwatch when run becomes hill walk", () => {
		const run: Exercise = { name: "Run", exerciseType: "cardio", sets: [], cardioStartedAt: 1000 };
		expect(swapLosesData(run, hillWalk)).toBe(false);
		expect(swapExercise(run, hillWalk)).toEqual({ ...run, name: "Hill walk" });
	});

	it("keeps a recorded duration", () => {
		const run: Exercise = { name: "Run", exerciseType: "cardio", sets: [], duration: "12:30" };
		expect(swapExercise(run, hillWalk).duration).toBe("12:30");
	});

	it("keeps logged sets, treating a missing type as weight", () => {
		const dip: Exercise = { name: "Dip", sets: [set(20, true), set(20, false)] };
		expect(swapLosesData(dip, bench)).toBe(false);
		expect(swapExercise(dip, bench)).toMatchObject({ name: "Bench", sets: dip.sets });
	});

	it("uses the new exercise's own numbers when nothing was logged", () => {
		const dip: Exercise = { name: "Dip", sets: [set(20, false)] };
		expect(swapExercise(dip, bench)).toEqual(bench);
	});

	it("starts fresh, and reports the loss, when the type differs", () => {
		const run: Exercise = { name: "Run", exerciseType: "cardio", sets: [], duration: "12:30" };
		expect(swapLosesData(run, bench)).toBe(true);
		expect(swapExercise(run, bench)).toEqual(bench);
	});
});
