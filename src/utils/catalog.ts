/**
 * Exercise catalog (from hasaneyldrm/exercises-dataset, exercise data MIT-licensed).
 * The data ships as catalog.json next to main.js and is loaded on first use.
 * GIFs/thumbnails are © Gym visual: never copied, only displayed from the dataset
 * repo, always with the attribution string.
 */

export interface CatalogExercise {
	id: string;
	/** name (lowercase in the source) */
	n: string;
	/** category / body part, e.g. "chest", "cardio" */
	c: string;
	/** equipment, e.g. "barbell" */
	e: string;
	/** target muscle */
	t: string;
	/** secondary muscles */
	m: string[];
	/** instruction steps (English) */
	s: string[];
	/** gif path relative to mediaBase */
	g: string;
	/** thumbnail path relative to mediaBase */
	i: string;
}

export interface Catalog {
	source: string;
	commit: string;
	license: string;
	mediaBase: string;
	attribution: string;
	exercises: CatalogExercise[];
}

export function displayName(ex: CatalogExercise): string {
	const n = ex.n.trim();
	return n.charAt(0).toUpperCase() + n.slice(1);
}

export function mediaUrl(catalog: Catalog, path: string): string {
	return catalog.mediaBase + path.split("/").map(encodeURIComponent).join("/");
}

function words(s: string): string[] {
	return s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.split(" ")
		.filter(Boolean);
}

/** Small synonym map so gym slang finds the dataset's wording. */
const SYNONYMS: Record<string, string[]> = {
	db: ["dumbbell"],
	bb: ["barbell"],
	kb: ["kettlebell"],
	bench: ["bench"],
	pulldown: ["pulldown", "pull down"],
	pulldowns: ["pulldown"],
	situp: ["sit up"],
	pullup: ["pull up"],
	pushup: ["push up"],
	pushups: ["push up"],
	abs: ["abs", "crunch"],
	ab: ["abs"],
	tricep: ["triceps"],
	bicep: ["biceps"],
	treadmill: ["run", "walk"],
	running: ["run"],
	walking: ["walk"],
};

function expand(token: string): string[] {
	const t = token.toLowerCase();
	const singular = t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t;
	return [...new Set([t, singular, ...(SYNONYMS[t] ?? [])])];
}

export interface CatalogFilter {
	query?: string;
	category?: string | null;
	equipment?: string | null;
}

/**
 * Search: every query word (or a synonym/singular of it) must appear in the name,
 * target or equipment. Name hits rank above target/equipment hits; shorter names first.
 */
export function searchCatalog(exercises: CatalogExercise[], filter: CatalogFilter, limit = 200): CatalogExercise[] {
	const tokens = words(filter.query ?? "");
	const scored: { ex: CatalogExercise; score: number }[] = [];

	for (const ex of exercises) {
		if (filter.category && ex.c !== filter.category) continue;
		if (filter.equipment && ex.e !== filter.equipment) continue;

		const name = ex.n.toLowerCase().replace(/-/g, " ");
		const other = `${ex.t} ${ex.e} ${ex.c} ${ex.m.join(" ")}`.toLowerCase();
		let score = 0;
		let ok = true;
		for (const tok of tokens) {
			const variants = expand(tok);
			if (variants.some((v) => name.includes(v))) score += 2;
			else if (variants.some((v) => other.includes(v))) score += 1;
			else {
				ok = false;
				break;
			}
		}
		if (!ok) continue;
		if (tokens.length && name.startsWith(tokens.join(" "))) score += 1;
		scored.push({ ex, score });
	}

	scored.sort((a, b) => b.score - a.score || a.ex.n.length - b.ex.n.length || a.ex.n.localeCompare(b.ex.n));
	return scored.slice(0, limit).map((x) => x.ex);
}

export function catalogFacets(exercises: CatalogExercise[]): { categories: string[]; equipment: string[] } {
	const count = (key: (e: CatalogExercise) => string) => {
		const m = new Map<string, number>();
		for (const e of exercises) m.set(key(e), (m.get(key(e)) ?? 0) + 1);
		return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
	};
	return { categories: count((e) => e.c), equipment: count((e) => e.e) };
}
