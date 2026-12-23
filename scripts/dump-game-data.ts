#!/usr/bin/env bun
/**
 * Dumps prototype data, locale and composited icons from the installed Factorio
 * (Windows build, run from WSL) into ./dump.
 *
 * - Runs factorio.exe with an isolated config (-c) and mod directory, so the
 *   user's AppData config, saves and mod list are never touched.
 * - The Steam build may print "Steam requires game restart" and exit at once;
 *   Steam then relaunches the game with the same arguments. We therefore wait
 *   until no factorio.exe process is left after each step.
 * - Refuses to run while Factorio is already running (we could not tell our
 *   process apart from the user's game).
 * - Finally creates a throwaway map (--create) with the helper mod in
 *   scripts/export-mod, which writes values the game only computes at runtime
 *   (derived item weights, per-quality stats) to factoriopedia-export.json, then
 *   runs that map for a few ticks (--benchmark) for the values that only exist
 *   after the first tick (factoriopedia-export-tick.json).
 *
 * Env: FACTORIO_DIR (WSL path to the Factorio install).
 * Flag: --export-only runs only the helper mod steps and replaces only their two
 * files in ./dump (for work on the helper mod).
 */
import { $ } from 'bun';
import {
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { join, resolve } from 'node:path';

const FACTORIO_DIR =
	process.env.FACTORIO_DIR ?? '/mnt/c/Program Files (x86)/Steam/steamapps/common/Factorio';
const EXE = join(FACTORIO_DIR, 'bin/x64/factorio.exe');
const MODS = ['base', 'elevated-rails', 'quality', 'recycler', 'space-age'];
/** Helper mod (scripts/export-mod) that exports runtime-computed values. */
const EXPORT_MOD = 'factoriopedia-export';
const EXPORT_FILE = `${EXPORT_MOD}.json`;
/** Written by the helper mod's on_tick, when the created map runs under --benchmark. */
const EXPORT_TICK_FILE = `${EXPORT_MOD}-tick.json`;
const OUT = resolve(import.meta.dir, '../dump');
const STEP_TIMEOUT_MS = 10 * 60 * 1000;
const EXPORT_ONLY = process.argv.includes('--export-only');

async function factorioRunning(): Promise<boolean> {
	const out = await $`tasklist.exe /FI "IMAGENAME eq factorio.exe" /NH`.quiet().nothrow().text();
	return /factorio\.exe/i.test(out);
}

/**
 * Waits until the run with `flag` has finished: its log (factorio-current.log in the
 * write dir) names the flag, reached "Factorio initialised" and said "Goodbye", and no
 * factorio.exe is left. When Steam relaunches the game, the first process exits at
 * once without initialising, so its log never satisfies this.
 */
async function waitForStep(logFile: string, flag: string): Promise<void> {
	const started = Date.now();
	for (;;) {
		if (Date.now() - started > STEP_TIMEOUT_MS)
			throw new Error(`${flag}: timed out, see ${logFile}`);
		await Bun.sleep(2000);
		const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
		const done =
			log.includes(`"${flag}"`) && log.includes('Factorio initialised') && /Goodbye\s*$/.test(log);
		if (done && !(await factorioRunning())) return;
	}
}

async function main() {
	if (!existsSync(EXE)) throw new Error(`factorio.exe not found: ${EXE}`);
	if (await factorioRunning()) {
		throw new Error('Factorio is running. Close the game before dumping data.');
	}
	if (EXPORT_ONLY && !existsSync(join(OUT, 'info.json'))) {
		throw new Error('--export-only needs an existing full dump: run `bun run dump` first');
	}

	const baseInfo = await Bun.file(join(FACTORIO_DIR, 'data/base/info.json')).json();
	const winTemp = (await $`cmd.exe /c "echo %TEMP%"`.quiet().text()).trim();
	const winRoot = `${winTemp}\\factoriopedia-dump`;
	const root = (await $`wslpath -u ${winRoot}`.quiet().text()).trim();

	rmSync(root, { recursive: true, force: true });
	mkdirSync(join(root, 'config'), { recursive: true });
	mkdirSync(join(root, 'mods'), { recursive: true });
	mkdirSync(join(root, 'write'), { recursive: true });

	writeFileSync(
		join(root, 'config/config.ini'),
		[
			'; version=13',
			'[path]',
			'read-data=__PATH__system-read-data__',
			`write-data=${winRoot}\\write`,
			'',
			'[general]',
			'locale=en',
			''
		].join('\r\n')
	);
	writeFileSync(
		join(root, 'mods/mod-list.json'),
		JSON.stringify(
			{ mods: [...MODS, EXPORT_MOD].map((name) => ({ name, enabled: true })) },
			null,
			2
		)
	);
	// The helper mod only has a control script, so it does not change the prototype dumps.
	const exportMod = join(root, 'mods', EXPORT_MOD);
	mkdirSync(exportMod);
	copyFileSync(join(import.meta.dir, 'export-mod/control.lua'), join(exportMod, 'control.lua'));
	writeFileSync(
		join(exportMod, 'info.json'),
		JSON.stringify(
			{
				name: EXPORT_MOD,
				version: '1.0.0',
				title: 'Factoriopedia export',
				author: 'factoriopedia',
				factorio_version: baseInfo.version.split('.').slice(0, 2).join('.'),
				dependencies: ['space-age']
			},
			null,
			2
		)
	);

	const args = ['-c', `${winRoot}\\config\\config.ini`, '--mod-directory', `${winRoot}\\mods`];
	const logFile = join(root, 'write/factorio-current.log');
	const save = `${winRoot}\\write\\export.zip`;
	const exportSteps: [flag: string, ...rest: string[]][] = [
		['--create', save],
		['--benchmark', save, '--benchmark-ticks', '60']
	];
	const steps: [flag: string, ...rest: string[]][] = EXPORT_ONLY
		? exportSteps
		: [['--dump-data'], ['--dump-prototype-locale'], ['--dump-icon-sprites'], ...exportSteps];
	for (const step of steps) {
		console.log(`> factorio.exe ${step.join(' ')}`);
		await $`${EXE} ${args} ${step}`.quiet().nothrow();
		await waitForStep(logFile, step[0]);
	}

	const scriptOutput = join(root, 'write/script-output');
	const required = EXPORT_ONLY
		? [EXPORT_FILE, EXPORT_TICK_FILE]
		: ['data-raw-dump.json', EXPORT_FILE, EXPORT_TICK_FILE];
	for (const f of required) {
		if (!existsSync(join(scriptOutput, f))) {
			throw new Error(`${f} was not written, see ${join(root, 'write/factorio-current.log')}`);
		}
	}

	if (EXPORT_ONLY) {
		for (const f of required) copyFileSync(join(scriptOutput, f), join(OUT, f));
		console.log(`done: ${required.map((f) => join(OUT, f)).join(', ')}`);
		return;
	}

	rmSync(OUT, { recursive: true, force: true });
	mkdirSync(OUT, { recursive: true });
	cpSync(scriptOutput, OUT, { recursive: true });

	// English locale files, for strings that are not part of the prototype locale dump
	// (e.g. technology modifier descriptions).
	for (const mod of ['core', ...MODS]) {
		const dir = join(FACTORIO_DIR, 'data', mod, 'locale/en');
		if (!existsSync(dir)) continue;
		mkdirSync(join(OUT, 'locale', mod), { recursive: true });
		for (const f of readdirSync(dir)) cpSync(join(dir, f), join(OUT, 'locale', mod, f));
	}

	writeFileSync(
		join(OUT, 'info.json'),
		JSON.stringify(
			{ version: baseInfo.version, mods: MODS, dumpedAt: new Date().toISOString() },
			null,
			2
		)
	);
	console.log(`done: ${OUT} (Factorio ${baseInfo.version})`);
}

await main();
