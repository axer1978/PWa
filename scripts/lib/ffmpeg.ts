import { spawnSync } from 'node:child_process';

/** Runs ffmpeg; on Windows without its own, the one in WSL. */
export function ffmpeg(args: string[]) {
	const own = spawnSync('ffmpeg', args, { encoding: 'utf8' });
	const run =
		own.error && process.platform === 'win32'
			? spawnSync('wsl', ['-d', 'Ubuntu', '--exec', 'ffmpeg', ...args], { encoding: 'utf8' })
			: own;
	if (run.status !== 0) {
		throw new Error(`ffmpeg failed: ${run.error?.message ?? run.stderr.slice(-500)}`);
	}
}
