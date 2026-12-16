import { describe, it, expect } from "vitest";
import { clockElapsedMs, elapsedSecondsSince, intervalPositionAt } from "../../src/utils/timer-schedule";

describe("elapsedSecondsSince", () => {
	it("derives elapsed time from the wall clock, not ticks", () => {
		const start = 1_000_000;
		// e.g. app was in the background for 12 minutes
		expect(elapsedSecondsSince(start, start + 12 * 60_000 + 400)).toBe(720);
	});

	it("never goes negative", () => {
		expect(elapsedSecondsSince(5000, 1000)).toBe(0);
	});
});

describe("clockElapsedMs", () => {
	it("adds the running stretch to accumulated time", () => {
		expect(clockElapsedMs({ startedAt: 10_000, accumulatedMs: 5_000 }, 13_000)).toBe(8_000);
	});

	it("is frozen while paused", () => {
		expect(clockElapsedMs({ startedAt: null, accumulatedMs: 5_000 }, 99_000)).toBe(5_000);
	});
});

describe("intervalPositionAt", () => {
	// count-in 10, work 40, rest 20, 3 intervals → total 10 + 3×60 = 190 s
	const at = (t: number) => intervalPositionAt(t, 10, 40, 20, 3);

	it("starts in the count-in", () => {
		expect(at(0)).toMatchObject({ runPhase: "countdown", remaining: 10, currentInterval: 1, done: false });
	});

	it("moves to work after the count-in", () => {
		expect(at(10)).toMatchObject({ runPhase: "work", remaining: 40, currentInterval: 1 });
	});

	it("moves to rest after work", () => {
		expect(at(55)).toMatchObject({ runPhase: "rest", remaining: 15, currentInterval: 1 });
	});

	it("tracks later intervals", () => {
		expect(at(75)).toMatchObject({ runPhase: "work", remaining: 35, currentInterval: 2 });
	});

	it("is done after the last rest", () => {
		expect(at(189).done).toBe(false);
		expect(at(190).done).toBe(true);
		expect(at(10_000).done).toBe(true);
	});

	it("gives a new phaseIndex on each transition", () => {
		expect(at(9).phaseIndex).toBe(0);
		expect(at(10).phaseIndex).toBe(1);
		expect(at(50).phaseIndex).toBe(2);
	});
});
