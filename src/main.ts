import { Plugin, WorkspaceLeaf, Notice, TFile, normalizePath } from "obsidian";
import { renameExerciseInMarkdown } from "./utils/merge";
import { displayName, type Catalog, type CatalogExercise } from "./utils/catalog";
import { CatalogBrowserModal, CatalogDetailModal } from "./components/catalog-modal";
import {
	DEFAULT_SETTINGS,
	type ActiveWorkout,
	type ExerciseType,
	type LiftOffSettings,
	type Workout,
	type WorkoutTemplate,
} from "./types";
import { LiftOffSettingTab } from "./settings";
import { WorkoutStore } from "./storage/workout-store";
import { TemplateStore } from "./storage/template-store";
import { HomeView, HOME_VIEW_TYPE } from "./views/home-view";
import { WorkoutView, WORKOUT_VIEW_TYPE } from "./views/workout-view";
import { DashboardView, DASHBOARD_VIEW_TYPE } from "./views/dashboard-view";
import { ConfirmModal } from "./components/modals";

interface PluginData {
	settings: LiftOffSettings;
	activeWorkout: ActiveWorkout | null;
}

export default class LiftOffPlugin extends Plugin {
	settings: LiftOffSettings = DEFAULT_SETTINGS;
	activeWorkout: ActiveWorkout | null = null;
	workoutStore: WorkoutStore = null!;
	templateStore: TemplateStore = null!;

	async onload() {
		await this.loadPluginData();

		this.workoutStore = new WorkoutStore(this.app, () => this.settings);
		this.templateStore = new TemplateStore(this.app, () => this.settings);

		this.registerView(HOME_VIEW_TYPE, (leaf) => new HomeView(leaf, this));
		this.registerView(WORKOUT_VIEW_TYPE, (leaf) => new WorkoutView(leaf, this));
		this.registerView(DASHBOARD_VIEW_TYPE, (leaf) => new DashboardView(leaf, this));

		this.addSettingTab(new LiftOffSettingTab(this.app, this));

		this.addRibbonIcon("dumbbell", "Open liftoff", () => {
			void this.showHomeView();
		});

		this.addCommand({
			id: "open-home",
			name: "Open home",
			callback: () => {
				void this.showHomeView();
			},
		});

		this.addCommand({
			id: "open-progress",
			name: "Open progress dashboard",
			callback: () => {
				void this.showDashboard();
			},
		});

		this.addCommand({
			id: "start-empty-workout",
			name: "Start empty workout",
			callback: () => {
				void this.startWorkout(null);
			},
		});

		this.addCommand({
			id: "resume-active-workout",
			name: "Resume active workout",
			checkCallback: (checking) => {
				if (!this.activeWorkout) return false;
				if (!checking) {
					void this.resumeActiveWorkout();
				}
				return true;
			},
		});
	}

	onunload() {}

	private getOrCreateLeaf(): WorkspaceLeaf {
		// Reuse an existing plugin leaf to avoid "No tab group" errors
		const existing =
			this.app.workspace.getLeavesOfType(HOME_VIEW_TYPE)[0] ??
			this.app.workspace.getLeavesOfType(WORKOUT_VIEW_TYPE)[0] ??
			this.app.workspace.getLeavesOfType(DASHBOARD_VIEW_TYPE)[0];
		return existing ?? this.app.workspace.getLeaf(false);
	}

	async showHomeView(): Promise<void> {
		const leaf = this.getOrCreateLeaf();

		// Clean up any extra leaves
		for (const l of this.app.workspace.getLeavesOfType(HOME_VIEW_TYPE)) {
			if (l !== leaf) l.detach();
		}
		for (const l of this.app.workspace.getLeavesOfType(WORKOUT_VIEW_TYPE)) {
			if (l !== leaf) l.detach();
		}

		await leaf.setViewState({
			type: HOME_VIEW_TYPE,
			active: true,
		});
		await this.app.workspace.revealLeaf(leaf);
	}

	async showDashboard(): Promise<void> {
		const leaf = this.getOrCreateLeaf();
		for (const type of [HOME_VIEW_TYPE, WORKOUT_VIEW_TYPE, DASHBOARD_VIEW_TYPE]) {
			for (const l of this.app.workspace.getLeavesOfType(type)) {
				if (l !== leaf) l.detach();
			}
		}
		await leaf.setViewState({ type: DASHBOARD_VIEW_TYPE, active: true });
		await this.app.workspace.revealLeaf(leaf);
	}

	async startWorkout(template: WorkoutTemplate | null): Promise<void> {
		if (this.activeWorkout) {
			const discard = await new ConfirmModal(
				this.app,
				"You have a workout in progress. Discard it and start a new one?"
			).openAndWait();
			if (!discard) {
				await this.resumeActiveWorkout();
				return;
			}
			await this.clearActiveWorkout();
		}

		const leaf = this.getOrCreateLeaf();

		// Clean up any extra leaves
		for (const l of this.app.workspace.getLeavesOfType(HOME_VIEW_TYPE)) {
			if (l !== leaf) l.detach();
		}
		for (const l of this.app.workspace.getLeavesOfType(WORKOUT_VIEW_TYPE)) {
			if (l !== leaf) l.detach();
		}

		await leaf.setViewState({
			type: WORKOUT_VIEW_TYPE,
			active: true,
		});
		await this.app.workspace.revealLeaf(leaf);

		const view = leaf.view;
		if (view instanceof WorkoutView) {
			if (template) {
				view.startFromTemplate(template);
			} else {
				view.startEmpty();
			}
		}
	}

	async resumeActiveWorkout(): Promise<void> {
		const active = this.activeWorkout;
		if (!active) {
			new Notice("No workout in progress.");
			return;
		}

		const leaf = this.getOrCreateLeaf();

		for (const l of this.app.workspace.getLeavesOfType(HOME_VIEW_TYPE)) {
			if (l !== leaf) l.detach();
		}
		for (const l of this.app.workspace.getLeavesOfType(WORKOUT_VIEW_TYPE)) {
			if (l !== leaf) l.detach();
		}

		await leaf.setViewState({
			type: WORKOUT_VIEW_TYPE,
			active: true,
		});
		await this.app.workspace.revealLeaf(leaf);

		const view = leaf.view;
		if (view instanceof WorkoutView) {
			view.resume(active);
		}
	}

	private catalog: Catalog | null = null;

	/** Load catalog.json (shipped next to main.js) on first use. */
	async loadCatalog(): Promise<Catalog | null> {
		if (this.catalog) return this.catalog;
		const path = normalizePath(`${this.manifest.dir}/catalog.json`);
		try {
			this.catalog = JSON.parse(await this.app.vault.adapter.read(path)) as Catalog;
		} catch {
			new Notice("Exercise catalog not found. Copy catalog.json into the LiftOff plugin folder.");
			return null;
		}
		return this.catalog;
	}

	/** Add (or link) a catalog exercise to the library; returns the library name and type. */
	async addCatalogExercise(ex: CatalogExercise): Promise<{ name: string; type: ExerciseType }> {
		const byId = this.settings.exerciseLibrary.find((e) => e.catalogId === ex.id);
		if (byId) return { name: byId.name, type: byId.exerciseType ?? "weight" };

		const name = displayName(ex);
		const type: ExerciseType = ex.c === "cardio" ? "cardio" : "weight";
		const existing = this.settings.exerciseLibrary.find((e) => e.name.toLowerCase() === name.toLowerCase());
		if (existing) {
			existing.catalogId = ex.id;
		} else {
			this.settings.exerciseLibrary.push({
				name,
				exerciseType: type === "weight" ? undefined : type,
				catalogId: ex.id,
			});
		}
		await this.saveSettings();
		return { name: existing?.name ?? name, type: existing?.exerciseType ?? type };
	}

	/** Open the catalog browser; `onChosen` receives the library name/type of the picked exercise. */
	async browseCatalog(onChosen: (name: string, type: ExerciseType) => void, initialQuery = ""): Promise<void> {
		const catalog = await this.loadCatalog();
		if (!catalog) return;
		new CatalogBrowserModal(this.app, catalog, this.settings.showExerciseMedia, (ex) => {
			void this.addCatalogExercise(ex).then(({ name, type }) => onChosen(name, type));
		}, { initialQuery }).open();
	}

	/** Pick a catalog exercise to link to an existing library entry. */
	async pickCatalogExercise(initialQuery: string, onPick: (ex: CatalogExercise) => void): Promise<void> {
		const catalog = await this.loadCatalog();
		if (!catalog) return;
		new CatalogBrowserModal(this.app, catalog, this.settings.showExerciseMedia, onPick, {
			initialQuery,
			title: "Link to catalog exercise",
			addLabel: "Link this exercise",
		}).open();
	}

	/** Show GIF + instructions for a library exercise linked to the catalog. */
	async showExerciseGuide(catalogId: string): Promise<void> {
		const catalog = await this.loadCatalog();
		const ex = catalog?.exercises.find((e) => e.id === catalogId);
		if (!catalog || !ex) return;
		new CatalogDetailModal(this.app, catalog, ex, this.settings.showExerciseMedia).open();
	}

	/** Workout and template notes that LiftOff owns (folders searched recursively). */
	private getLiftOffFiles(): { workouts: TFile[]; templates: TFile[] } {
		const inFolder = (file: TFile, folder: string) => {
			const prefix = normalizePath(folder) + "/";
			return file.path.startsWith(prefix);
		};
		const all = this.app.vault.getMarkdownFiles();
		return {
			workouts: all.filter((f) => inFolder(f, this.settings.workoutFolder)),
			templates: all.filter((f) => inFolder(f, this.settings.templateFolder)),
		};
	}

	/** Dry run: how many notes a merge would change. */
	async previewMerge(fromNames: string[], to: string): Promise<{ workouts: number; templates: number }> {
		const { workouts, templates } = this.getLiftOffFiles();
		const count = async (files: TFile[]) => {
			let n = 0;
			for (const f of files) {
				const content = await this.app.vault.cachedRead(f);
				if (renameExerciseInMarkdown(content, fromNames, to).count > 0) n++;
			}
			return n;
		};
		return { workouts: await count(workouts), templates: await count(templates) };
	}

	/**
	 * Merge exercises: rename every occurrence of `fromNames` to `to` in workout
	 * notes, templates and the in-progress workout. The library entry itself is
	 * handled by the caller.
	 */
	async mergeExercises(fromNames: string[], to: string): Promise<{ workouts: number; templates: number }> {
		const { workouts, templates } = this.getLiftOffFiles();
		const rewrite = async (files: TFile[]) => {
			let n = 0;
			for (const f of files) {
				let changed = false;
				await this.app.vault.process(f, (content) => {
					const r = renameExerciseInMarkdown(content, fromNames, to);
					changed = r.count > 0;
					return r.content;
				});
				if (changed) n++;
			}
			return n;
		};
		const result = { workouts: await rewrite(workouts), templates: await rewrite(templates) };

		if (this.activeWorkout) {
			const from = new Set(fromNames.map((n) => n.toLowerCase()));
			for (const ex of this.activeWorkout.workout.exercises) {
				if (from.has(ex.name.toLowerCase())) ex.name = to;
			}
			await this.savePluginData();
		}
		return result;
	}

	/** Set an exercise's type in the library and in every template that uses it. */
	async setExerciseType(name: string, type: ExerciseType): Promise<void> {
		const lower = name.toLowerCase();
		const stored = type === "weight" ? undefined : type;
		const entry = this.settings.exerciseLibrary.find((e) => e.name.toLowerCase() === lower);
		if (entry) {
			entry.exerciseType = stored;
		} else {
			this.settings.exerciseLibrary.push({ name, exerciseType: stored });
		}
		await this.saveSettings();

		for (const template of await this.templateStore.getTemplates()) {
			let changed = false;
			for (const ex of template.exercises) {
				if (ex.name.toLowerCase() === lower && (ex.exerciseType ?? "weight") !== type) {
					ex.exerciseType = stored;
					changed = true;
				}
			}
			if (changed) await this.templateStore.saveTemplate(template);
		}
	}

	async persistActiveWorkout(
		workout: Workout,
		startTimeMs: number,
		rest: ActiveWorkout["rest"] = null
	): Promise<void> {
		this.activeWorkout = { workout, startTimeMs, rest };
		await this.savePluginData();
	}

	async clearActiveWorkout(): Promise<void> {
		this.activeWorkout = null;
		await this.savePluginData();
	}

	async loadPluginData() {
		const raw = (await this.loadData()) as Partial<PluginData & LiftOffSettings> | null;
		if (raw && typeof raw === "object" && "settings" in raw && raw.settings) {
			this.settings = { ...DEFAULT_SETTINGS, ...raw.settings };
			this.activeWorkout = raw.activeWorkout ?? null;
		} else {
			// Legacy shape: data.json was the settings object itself.
			this.settings = { ...DEFAULT_SETTINGS, ...(raw as Partial<LiftOffSettings> | null) };
			this.activeWorkout = null;
		}
	}

	async saveSettings() {
		await this.savePluginData();
	}

	private async savePluginData(): Promise<void> {
		const data: PluginData = {
			settings: this.settings,
			activeWorkout: this.activeWorkout,
		};
		await this.saveData(data);
	}
}
