import { build } from 'esbuild';
await build({
    entryPoints: ['server/index.ts', 'server/worker.ts'], outdir: 'dist-server',
    outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node',
    target: 'node22', format: 'esm', packages: 'external', sourcemap: true,
    logLevel: 'info',
});
