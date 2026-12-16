import type { Workout } from "../types";
import { formatDuration } from "./duration";
import { yamlScalar } from "./merge";

export function workoutToFrontmatter(workout: Workout): string {
	const lines: string[] = ["---"];

	lines.push(`type: ${workout.type}`);
	if (workout.template) {
		lines.push(`template: ${yamlScalar(workout.template)}`);
	}
	lines.push(`date: "${workout.date}"`);
	lines.push(`start: "${workout.start}"`);
	if (workout.end) {
		lines.push(`end: "${workout.end}"`);
	}
	if (workout.duration !== null) {
		lines.push(`duration: ${workout.duration}`);
	}

	lines.push("exercises:");
	for (const exercise of workout.exercises) {
		lines.push(`  - name: ${yamlScalar(exercise.name)}`);
		if (exercise.exerciseType === "timer") {
			lines.push(`    exerciseType: timer`);
			lines.push(`    workSeconds: ${exercise.workSeconds ?? 0}`);
			lines.push(`    restSeconds: ${exercise.restSeconds ?? 0}`);
			lines.push(`    intervals: ${exercise.intervals ?? 0}`);
		} else if (exercise.exerciseType === "cardio") {
			lines.push(`    exerciseType: cardio`);
			if (exercise.duration) {
				lines.push(`    duration: ${exercise.duration}`);
			}
		} else {
			lines.push("    sets:");
			for (const set of exercise.sets) {
				lines.push(`      - { weight: ${set.weight}, reps: ${set.reps}, unit: ${set.unit} }`);
			}
		}
	}

	lines.push("---");
	return lines.join("\n");
}


export function workoutToMarkdownBody(workout: Workout): string {
	const title = workout.template ?? "Workout";
	const dateParts = workout.date.split("-");
	const dateObj = new Date(
		parseInt(dateParts[0]!),
		parseInt(dateParts[1]!) - 1,
		parseInt(dateParts[2]!)
	);
	const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
	const formattedDate = `${monthNames[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;

	const lines: string[] = [`# ${title} — ${formattedDate}`, ""];

	for (const exercise of workout.exercises) {
		lines.push(`## ${exercise.name}`);
		if (exercise.exerciseType === "timer") {
			const w = formatDuration(exercise.workSeconds ?? 0);
			const r = formatDuration(exercise.restSeconds ?? 0);
			const n = exercise.intervals ?? 0;
			lines.push(`Intervals: ${n} \u00D7 ${w} work / ${r} rest`);
		} else if (exercise.exerciseType === "cardio") {
			lines.push(`Duration: ${exercise.duration ?? "\u2014"}`);
		} else {
			lines.push("| Set | Weight | Reps |");
			lines.push("|-----|--------|------|");
			exercise.sets.forEach((set, i) => {
				const weightStr = `${set.weight} ${set.unit}`;
				lines.push(
					`| ${String(i + 1).padEnd(3)} | ${weightStr.padEnd(6)} | ${String(set.reps).padEnd(4)} |`
				);
			});
		}
		lines.push("");
	}

	return lines.join("\n").trimEnd();
}

export function workoutToFullMarkdown(workout: Workout): string {
	return workoutToFrontmatter(workout) + "\n" + workoutToMarkdownBody(workout) + "\n";
}
