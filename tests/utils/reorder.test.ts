import { describe, it, expect } from "vitest";
import { moveItem, moveTarget, remapIndex } from "../../src/utils/reorder";

const list = ["chest dip", "bench", "curl-up", "plank"];

describe("reorder", () => {
	it("computes targets and clamps at the ends", () => {
		expect(moveTarget(2, 4, "up")).toBe(1);
		expect(moveTarget(0, 4, "up")).toBe(0);
		expect(moveTarget(3, 4, "down")).toBe(3);
		expect(moveTarget(2, 4, "top")).toBe(0);
		expect(moveTarget(0, 4, "bottom")).toBe(3);
	});

	it("moves curl-up before chest dip", () => {
		expect(moveItem(list, 2, 0)).toEqual(["curl-up", "chest dip", "bench", "plank"]);
		expect(list).toEqual(["chest dip", "bench", "curl-up", "plank"]); // not mutated
	});

	it("moves down", () => {
		expect(moveItem(list, 0, 3)).toEqual(["bench", "curl-up", "plank", "chest dip"]);
	});

	it("keeps track of other items (e.g. the card the rest timer is under)", () => {
		for (const [from, to] of [[2, 0], [0, 3], [1, 2], [3, 1]] as const) {
			const moved = moveItem(list, from, to);
			list.forEach((name, i) => expect(moved[remapIndex(i, from, to)]).toBe(name));
		}
	});
});
