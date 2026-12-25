import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// A separate site from the main app, sharing its sign-in and API client.
export default defineConfig({
    root: __dirname,
    envDir: path.resolve(__dirname, '..'),
    server: { port: 3010, strictPort: true },
    css: { postcss: {} }, // plain CSS; skip the main app's Tailwind setup
    plugins: [react()],
});
