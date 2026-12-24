import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    server: {
        port: 3000,
        // Fail loudly if 3000 is taken instead of silently moving to another port —
        // the server's dev CORS + the "open localhost:3000" instructions both assume 3000.
        // `npm run dev:all` frees the port first, so this only trips on a real conflict.
        strictPort: true,
        host: '0.0.0.0',
    },
    plugins: [react()],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, 'src'),
        }
    }
});
