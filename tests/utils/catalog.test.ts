import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { catalogFacets, displayName, mediaUrl, searchCatalog, type Catalog } from "../../src/utils/catalog";

const catalog = JSON.parse(fs.readFileSync("catalog.json", "utf8")) as Catalog;
const names = (q: string, f = {}) => searchCatalog(catalog.exercises, { query: q, ...f }, 10).map((e) => e.n);

describe("catalog.json", () => {
	it("has the full dataset with attribution", () => {
		expect(catalog.exercises.length).toBeGreaterThan(1300);
		expect(catalog.attribution).toContain("Gym visual");
		expect(catalog.mediaBase).toMatch(/^https:\/\/raw\.githubusercontent\.com\/hasaneyldrm\/exercises-dataset\/[0-9a-f]{40}\/$/);
	});
});

describe("searchCatalog", () => {
	it("finds exercises by name words in any order", () => {
		expect(names("bench press barbell")).toContain("barbell bench press");
		expect(names("leg press").length).toBeGreaterThan(0);
	});

	it("understands gym abbreviations and plurals", () => {
		expect(names("db shoulder press").some((n) => n.includes("dumbbell") && n.includes("shoulder press"))).toBe(true);
		expect(names("calf raises").every((n) => n.includes("calf raise"))).toBe(true);
	});

	it("filters by category and equipment", () => {
		const r = searchCatalog(catalog.exercises, { category: "cardio" });
		expect(r.length).toBeGreaterThan(0);
		expect(r.every((e) => e.c === "cardio")).toBe(true);
		const b = searchCatalog(catalog.exercises, { query: "curl", equipment: "barbell" });
		expect(b.every((e) => e.e === "barbell")).toBe(true);
	});

	it("returns nothing for nonsense", () => {
		expect(names("xyzzy")).toEqual([]);
	});
});

describe("helpers", () => {
	it("capitalises names and builds media URLs", () => {
		const ex = catalog.exercises[0]!;
		expect(displayName(ex)).toBe(ex.n.charAt(0).toUpperCase() + ex.n.slice(1));
		expect(mediaUrl(catalog, ex.g)).toBe(catalog.mediaBase + ex.g);
	});

	it("lists facets by frequency", () => {
		const f = catalogFacets(catalog.exercises);
		expect(f.categories).toContain("chest");
		expect(f.equipment).toContain("barbell");
	});
});
