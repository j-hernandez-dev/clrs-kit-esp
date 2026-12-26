import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    plugins: [react()],
    base: "./",
    build: {
        // La política de contenidos de las vistas no admite fuentes `data:`, y Vite incrusta
        // así los archivos pequeños: una de las de KaTeX lo es.
        assetsInlineLimit: file => /\.(?:woff2?|ttf)$/u.test(file) ? false : undefined
    }
});
