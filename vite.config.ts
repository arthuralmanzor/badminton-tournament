import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes sw.js with the list of every built file, so one visit is enough to work offline. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    // Vite adds index.html to the bundle in a plugin of its own, so this one runs after it.
    enforce: 'post',
    generateBundle(_, bundle) {
      const hash = createHash('sha256');
      const files: string[] = [];
      for (const [name, file] of Object.entries(bundle)) {
        hash.update(name).update(file.type === 'chunk' ? file.code : file.source);
        // Some hosts redirect /index.html to /, and a redirected page can't be served offline.
        files.push(name === 'index.html' ? './' : name);
      }
      if (!files.includes('./')) this.error('index.html is missing from the offline files.');
      for (const name of readdirSync('public')) {
        hash.update(name).update(readFileSync(`public/${name}`));
        files.push(name);
      }
      const worker = readFileSync('src/sw.js', 'utf8');
      const version = hash.update(worker).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: worker.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  // Relative paths, so the site also works from a subfolder such as user.github.io/name/.
  base: './',
  plugins: [offline()],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
