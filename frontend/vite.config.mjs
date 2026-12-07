import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, searchForWorkspaceRoot } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'REACT_APP_'), ...process.env };
  const emulators = env.REACT_APP_USE_EMULATORS === 'true';
  const apiTarget = env.DEV_API_PROXY_TARGET || (emulators ? 'http://127.0.0.1:8000' : undefined);

  return {
    plugins: [react()],
    envPrefix: 'REACT_APP_',
    define: { 'import.meta.env.REACT_APP_USE_EMULATORS': JSON.stringify(String(emulators)) },
    server: {
      host: env.HOST || '127.0.0.1',
      port: Number(env.PORT || 3000),
      strictPort: true,
      fs: { allow: [
        searchForWorkspaceRoot(process.cwd()),
        fileURLToPath(new URL('../ios-native/RAGScholar/RAGScholar/ThemeCatalogue.json', import.meta.url)),
      ] },
      proxy: apiTarget ? { '/api/v1': { target: apiTarget, changeOrigin: true } } : {},
    },
    build: { outDir: 'build', sourcemap: false },
    test: { include: ['src/**/*.test.{ts,tsx}'] },
  };
});
