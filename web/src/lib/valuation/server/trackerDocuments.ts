import { env } from '$env/dynamic/private';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export type DocumentLink = { url: string; title: string; date?: string };
/** Identity hints and Screener's concall links let the document service work when BSE's API is blocked. */
export type DocumentRequest = { bseCode: string; quarters: string[]; refresh: boolean; nseSymbol?: string; documentLinks?: DocumentLink[] };

/**
 * Company documents (concall transcripts, presentations) through the Python service in
 * services/concall, whose PDFs persist in valuation.master_tracker_documents. In production the
 * service is its own container on the internal Docker network (CONCALL_INTERNAL_URL, for example
 * http://concall:8000); locally, without that URL, it runs as a subprocess from the repo.
 */
export async function internalTrackerDocuments(input: DocumentRequest) {
	if (env.CONCALL_INTERNAL_URL) {
		if (!env.CONCALL_SERVICE_TOKEN) throw new Error('Internal document service is not configured');
		const response = await fetch(new URL('/_internal/concall-research', env.CONCALL_INTERNAL_URL), {
			method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.CONCALL_SERVICE_TOKEN}` },
			body: JSON.stringify(input), signal: AbortSignal.timeout(180000)
		});
		if (!response.ok) throw new Error(`Internal document service returned HTTP ${response.status}`);
		return response.json();
	}
	const directory = resolve('../services/concall');
	const virtualPython = resolve(directory, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
	return new Promise((done, reject) => {
		const processHandle = spawn(existsSync(virtualPython) ? virtualPython : 'python3', ['internal.py'], { cwd: directory, env: { ...process.env, ...env }, timeout: 180000, windowsHide: true });
		let output = '';
		processHandle.stdout.on('data', (chunk) => { output += chunk; });
		processHandle.stderr.resume();
		processHandle.on('error', reject);
		processHandle.on('close', (code) => { if (code !== 0) reject(new Error('Internal document research failed')); else { try { done(JSON.parse(output)); } catch { reject(new Error('Invalid internal research response')); } } });
		processHandle.stdin.end(JSON.stringify(input));
	});
}
