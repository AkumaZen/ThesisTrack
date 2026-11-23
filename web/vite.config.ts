import tailwindcss from '@tailwindcss/vite';
import adapterVercel from '@sveltejs/adapter-vercel';
import adapterNode from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Vercel is the default. ADAPTER=node (set at build time) builds a standalone Node server into
// build/ for EC2 instead; see deploy/ec2/README.md.
const adapter =
	process.env.ADAPTER === 'node' ? adapterNode({ out: 'build' }) : adapterVercel({ runtime: 'nodejs24.x' });

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter
		})
	],
	server: {
		watch: {
			// Docker Desktop's Windows bind mount doesn't reliably forward native
			// filesystem change events into the container, so Vite's default
			// chokidar watcher silently misses edits made on the host. Polling
			// works around that, but a short interval across the whole bind
			// mount (including node_modules) can starve the event loop badly
			// enough that the dev server never answers a single request - a
			// longer interval and explicit node_modules/.git ignores keep it
			// working without that cost.
			usePolling: true,
			interval: 1000,
			ignored: ['**/node_modules/**', '**/.git/**', '**/.svelte-kit/**', '**/.vercel/**', '**/test-results/**', '**/playwright-report/**']
		}
	}
});
