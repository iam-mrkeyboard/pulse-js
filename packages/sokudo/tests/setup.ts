import { GlobalRegistrator } from '@happy-dom/global-registrator';

/** Keep the listeners of the document, for `helpers/events.ts`. All test files have the same one, and their own modules. */
function watch() {
  const added: any[][] = ((document as any).__listeners = []);
  const add = document.addEventListener as (...args: any[]) => void;
  document.addEventListener = function (this: Document, ...args: any[]) {
    added.push(args);
    add.apply(this, args);
  };
}

// Tests of the dev server put the browser's names away. After those there is a new document.
const register = GlobalRegistrator.register;
GlobalRegistrator.register = (...args) => {
  register.apply(GlobalRegistrator, args);
  watch();
};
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
