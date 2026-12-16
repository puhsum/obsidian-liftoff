// Build catalog.json (English-only, compact) from hasaneyldrm/exercises-dataset's data/exercises.json.
//   node scripts/build-catalog.mjs <path to exercises.json> <commit sha>
// Only the MIT-licensed exercise data is copied. Media (GIFs/thumbnails) is © Gym visual and is NOT
// copied; the plugin loads it on demand from the dataset repo and shows the required attribution.
import fs from "node:fs";

const [src, sha] = process.argv.slice(2);
if (!src || !sha) throw new Error("usage: build-catalog.mjs <exercises.json> <commit sha>");
const data = JSON.parse(fs.readFileSync(src, "utf8"));

const exercises = data.map((x) => ({
	id: x.id,
	n: x.name,
	c: x.category,
	e: x.equipment,
	t: x.target,
	m: Array.isArray(x.secondary_muscles) ? x.secondary_muscles : [],
	s: x.instruction_steps?.en ?? (x.instructions?.en ? [x.instructions.en] : []),
	g: x.gif_url,
	i: x.image,
}));

const out = {
	source: "https://github.com/hasaneyldrm/exercises-dataset",
	commit: sha,
	license:
		"Exercise data: MIT License, Copyright (c) 2026 Hasan Emir Yıldırım. " +
		"Media (GIFs/images, loaded on demand, not included): © Gym visual — https://gymvisual.com/",
	mediaBase: `https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/${sha}/`,
	attribution: "© Gym visual — https://gymvisual.com/",
	exercises,
};
fs.writeFileSync("catalog.json", JSON.stringify(out));
console.log(`catalog.json: ${exercises.length} exercises, ${(fs.statSync("catalog.json").size / 1024).toFixed(0)} KB`);
