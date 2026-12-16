/**
 * Exercise de-duplication: find likely misspellings and rename an exercise
 * inside workout/template markdown without touching anything else in the file.
 */

/** Quote a YAML scalar only when it needs it (keeps existing files' unquoted style). */
export function yamlScalar(value: string): string {
	const needsQuotes =
		value === "" ||
		/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
		/[:#]\s|\s#|:$/.test(value) ||
		/\s$/.test(value) ||
		/^(true|false|yes|no|on|off|null|~)$/i.test(value) ||
		/^[-+]?(\d|\.\d)/.test(value);
	return needsQuotes ? JSON.stringify(value) : value;
}

function stripQuotes(raw: string): string {
	const t = raw.trim();
	if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
		if (t.startsWith('"')) {
			try {
				return JSON.parse(t) as string;
			} catch {
				return t.slice(1, -1);
			}
		}
		return t.slice(1, -1).replace(/''/g, "'");
	}
	return t;
}

export interface RenameResult {
	content: string;
	/** number of exercise entries renamed */
	count: number;
}

/**
 * Rename exercises in a LiftOff workout or template note.
 * - frontmatter: `- name: <old>` list items (quoted or not)
 * - body: `## <old>` headings (workout notes render one per exercise)
 * Names match case-insensitively. Everything else is left byte-for-byte as is.
 */
export function renameExerciseInMarkdown(content: string, fromNames: string[], to: string): RenameResult {
	const from = new Set(fromNames.map((n) => n.trim().toLowerCase()));
	const eol = content.includes("\r\n") ? "\r\n" : "\n";
	const lines = content.split(/\r?\n/);
	let count = 0;

	let inFrontmatter = false;
	let frontmatterDone = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (line.trim() === "---" && !frontmatterDone) {
			if (i === 0) {
				inFrontmatter = true;
				continue;
			}
			if (inFrontmatter) {
				inFrontmatter = false;
				frontmatterDone = true;
				continue;
			}
		}

		if (inFrontmatter) {
			const m = line.match(/^(\s*-\s+name:\s*)(.*?)\s*$/);
			if (m && from.has(stripQuotes(m[2]!).toLowerCase())) {
				lines[i] = m[1] + yamlScalar(to);
				count++;
			}
		} else if (frontmatterDone || i > 0) {
			const h = line.match(/^##\s+(.*?)\s*$/);
			if (h && from.has(h[1]!.toLowerCase())) {
				lines[i] = `## ${to}`;
			}
		}
	}

	return { content: lines.join(eol), count };
}

// ---------------------------------------------------------------------------
// Duplicate suggestions
// ---------------------------------------------------------------------------

/** Lowercase, drop punctuation, crude singularization per word ("raises" → "raise"). */
export function normalizeExerciseName(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, " ")
		.split(/\s+/)
		.filter(Boolean)
		.map((w) => {
			if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
			if (w.length > 4 && /(ches|shes|xes)$/.test(w)) return w.slice(0, -2);
			if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
			return w;
		})
		.join(" ");
}

export function levenshtein(a: string, b: string): number {
	if (a === b) return 0;
	if (!a.length) return b.length;
	if (!b.length) return a.length;
	let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		for (let j = 1; j <= b.length; j++) {
			cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
		prev = cur;
	}
	return prev[b.length]!;
}

/** 0..1 similarity of two exercise names. */
export function nameSimilarity(a: string, b: string): number {
	const na = normalizeExerciseName(a).replace(/\s/g, "");
	const nb = normalizeExerciseName(b).replace(/\s/g, "");
	if (!na || !nb) return 0;
	if (na === nb) return 1;
	return 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
}

export interface DuplicateSuggestion {
	a: string;
	b: string;
	score: number;
}

/**
 * Pairs of names that are probably the same exercise.
 * - spelling is very close (similarity ≥ threshold), or
 * - one is the other plus a single extra word at the end ("Bench" / "Bench press")
 */
export function findDuplicateSuggestions(names: string[], threshold = 0.76): DuplicateSuggestion[] {
	const out: DuplicateSuggestion[] = [];
	for (let i = 0; i < names.length; i++) {
		for (let j = i + 1; j < names.length; j++) {
			const a = names[i]!;
			const b = names[j]!;
			let score = nameSimilarity(a, b);
			if (score < threshold) {
				const wa = normalizeExerciseName(a).split(" ");
				const wb = normalizeExerciseName(b).split(" ");
				const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
				const isPrefixPlusOne =
					long.length === short.length + 1 &&
					short.join(" ").length >= 4 &&
					short.every((w, k) => w === long[k]);
				if (isPrefixPlusOne) score = threshold;
			}
			if (score >= threshold) out.push({ a, b, score });
		}
	}
	return out.sort((x, y) => y.score - x.score);
}
