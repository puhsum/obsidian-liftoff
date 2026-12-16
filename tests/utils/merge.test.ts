import { describe, it, expect } from "vitest";
import {
	findDuplicateSuggestions,
	nameSimilarity,
	renameExerciseInMarkdown,
	yamlScalar,
} from "../../src/utils/merge";

const workoutNote = [
	"---",
	"type: workout",
	'date: "2026-06-07"',
	"exercises:",
	"  - name: Bench",
	"    sets:",
	"      - { weight: 60, reps: 8, unit: kg }",
	'  - name: "calf raises"',
	"    sets:",
	"      - { weight: 0, reps: 20, unit: kg }",
	"  - name: Squat",
	"    sets: []",
	"---",
	"# Workout — Jun 7, 2026",
	"",
	"## Bench",
	"| Set | Weight | Reps |",
	"",
	"## calf raises",
	"Some note mentioning Bench stays as is",
	"",
].join("\n");

describe("renameExerciseInMarkdown", () => {
	it("renames frontmatter entries and body headings, case-insensitively", () => {
		const r = renameExerciseInMarkdown(workoutNote, ["bench"], "Bench press");
		expect(r.count).toBe(1);
		expect(r.content).toContain("  - name: Bench press\n");
		expect(r.content).toContain("## Bench press\n");
		expect(r.content).toContain("Some note mentioning Bench stays as is");
		expect(r.content).toContain("  - name: Squat");
	});

	it("handles quoted names and several sources at once", () => {
		const r = renameExerciseInMarkdown(workoutNote, ["Calf Raises", "Bench"], "Calf raise");
		expect(r.count).toBe(2);
		expect(r.content).not.toContain('"calf raises"');
	});

	it("leaves the file untouched when nothing matches", () => {
		const r = renameExerciseInMarkdown(workoutNote, ["Deadlift"], "Deadlifts");
		expect(r.count).toBe(0);
		expect(r.content).toBe(workoutNote);
	});

	it("preserves CRLF line endings", () => {
		const crlf = workoutNote.replace(/\n/g, "\r\n");
		const r = renameExerciseInMarkdown(crlf, ["Squat"], "Back squat");
		expect(r.content).toContain("  - name: Back squat\r\n");
		expect(r.content.split("\r\n").length).toBe(crlf.split("\r\n").length);
	});

	it("quotes names that would break YAML", () => {
		const r = renameExerciseInMarkdown(workoutNote, ["Squat"], "Squat: low bar");
		expect(r.content).toContain('  - name: "Squat: low bar"');
	});
});

describe("yamlScalar", () => {
	it("keeps plain names unquoted", () => {
		expect(yamlScalar("Bench press")).toBe("Bench press");
		expect(yamlScalar("Db-rows")).toBe("Db-rows");
	});
	it("quotes risky names", () => {
		expect(yamlScalar("Yes")).toBe('"Yes"');
		expect(yamlScalar("3/4 squat")).toBe('"3/4 squat"');
		expect(yamlScalar("A: B")).toBe('"A: B"');
	});
});

describe("duplicate suggestions", () => {
	// Real names from the exercise library
	const library = [
		"Abb crunches", "Abs crunch", "Bench", "Bench press", "Calf Raises", "Calves raises",
		"Db Shoulder raises", "Db shoulder raise", "Hyperextention", "Hypertension",
		"Leg abduction", "Leg aductor", "Squat", "Single leg squat", "Leg curl", "Leg press",
		"Machine row", "Cable rows",
	];
	const pairs = findDuplicateSuggestions(library).map((p) => [p.a, p.b].sort().join(" | "));

	it("finds obvious misspellings", () => {
		expect(pairs).toContain("Abb crunches | Abs crunch");
		expect(pairs).toContain("Calf Raises | Calves raises");
		expect(pairs).toContain("Db Shoulder raises | Db shoulder raise");
		expect(pairs).toContain("Hyperextention | Hypertension");
		expect(pairs).toContain("Bench | Bench press");
	});

	it("does not pair genuinely different exercises", () => {
		expect(pairs).not.toContain("Leg abduction | Leg aductor");
		expect(pairs).not.toContain("Single leg squat | Squat");
		expect(pairs).not.toContain("Leg curl | Leg press");
		expect(pairs).not.toContain("Cable rows | Machine row");
	});

	it("scores identical-after-normalising names as 1", () => {
		expect(nameSimilarity("Db shoulder raise", "DB Shoulder Raises")).toBe(1);
	});
});
