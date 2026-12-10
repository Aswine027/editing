import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxy = {
    target: 'http://127.0.0.1:5000',
    changeOrigin: true,
    configure(proxy) {
        proxy.on('error', (_err, _req, res) => {
            if (res && !res.headersSent && typeof res.writeHead === 'function') {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ message: 'Server reconnecting, please wait…' }));
            }
        });
    }
};

export default defineConfig({
    plugins: [react()],
    server: { port: 5173, strictPort: true, proxy: { '/api': apiProxy, '/uploads': apiProxy } }
});
