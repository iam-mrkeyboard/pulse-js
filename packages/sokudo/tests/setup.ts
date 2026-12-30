import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();

// Tests import the scripts of a build from its folder. In a browser, /assets/ is on the site.
// Changed while loading, not with onResolve: Bun 1.4 keeps what that returns on disk, and the
// next run would look in the folder of this one.
Bun.plugin({
  name: 'assets of a build',
  setup(build) {
    // A query, such as ?early, runs a script once more.
    build.onLoad({ filter: /[\\/]assets[\\/][^\\/]+\.js(\?.*)?$/ }, async ({ path }) => ({
      contents: (await Bun.file(path.replace(/\?.*$/, '')).text()).replace(/\b(from|import)(\s*\(?\s*["'])\/assets\//g, '$1$2./'), loader: 'js',
    }));
  },
});
