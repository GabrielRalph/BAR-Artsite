import { defineConfig } from "vite";
import { cpSync, existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

// Every page to build: the root index.html plus <Folder>/index.html one level down
// (e.g. Entrance/index.html). Adding a new folder with an index.html picks it up.
const IGNORED_DIRS = new Set(["node_modules", "dist", "src", "assets", "public"]);
const pages = { main: resolve(__dirname, "index.html") };
for (const entry of readdirSync(__dirname, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue;
  const page = resolve(__dirname, entry.name, "index.html");
  if (existsSync(page)) pages[entry.name] = page;
}

// Files are loaded at runtime via import.meta.resolve("../assets/..."), which Vite
// doesn't bundle, so copy the assets folder into the build as-is.
export default defineConfig({
  base: "./",

  build: {
    rollupOptions: {
      input: pages,
    },
  },

  plugins: [
    {
      name: "copy-assets",
      apply: "build",
      closeBundle() {
        cpSync("assets", "dist/assets", {
          recursive: true,
          filter: (src) => !src.includes("private") && !src.endsWith(".DS_Store"),
        });
      },
    },
  ],
});
