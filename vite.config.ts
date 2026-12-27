import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'vendor-three-addons',
              test: /[\\/]node_modules[\\/]three[\\/]examples[\\/]/,
              priority: 40,
            },
            {
              name: 'vendor-three-core',
              test: /[\\/]node_modules[\\/]three[\\/]build[\\/]three\.core\.js/,
              priority: 35,
            },
            {
              name: 'vendor-three-webgl',
              test: /[\\/]node_modules[\\/]three[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-postprocessing',
              test: /[\\/]node_modules[\\/]postprocessing[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-quarks',
              test: /[\\/]node_modules[\\/](three\.quarks|quarks\.core)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|zustand)[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-audio',
              test: /[\\/]node_modules[\\/]howler[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  server: {
    host: true,
    allowedHosts: ['.trycloudflare.com'],
  },
  preview: {
    host: true,
    allowedHosts: ['.trycloudflare.com'],
  },
});
