/** Types for `import Counter from './Counter.soku'` in a .ts file. Add "sokudo/soku" to `types` in tsconfig.json. */
declare module '*.soku' {
  const component: (props?: Record<string, unknown>) => Element;
  export default component;
}
