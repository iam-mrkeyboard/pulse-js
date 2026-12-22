/** Types for `import Counter from './Counter.pulse'` in a .ts file. Add "sokudo/pulse" to `types` in tsconfig.json. */
declare module '*.pulse' {
  const component: (props?: Record<string, unknown>) => Element;
  export default component;
}
