import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();

// Tests import the scripts of a build from its folder. In a browser, /assets/ is on the site.
Bun.plugin({
  name: 'assets of a build',
  setup(build) {
    build.onResolve({ filter: /^\/assets\// }, ({ path: url, importer }) => ({ path: path.join(path.dirname(importer), path.basename(url)) }));
  },
});
