// ============================================================================
// FILE: src/bundler/types.ts - FIXED VERSION
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

export interface ImportDeclaration {
  source: string;
  specifiers: Array<{
    imported: string;
    local: string;
  }>;
  isComponent: boolean;
  isRuntime: boolean;
}

export interface ExportDeclaration {
  name: string;
  type: 'default' | 'named';
}

export interface DependencyGraph {
  nodes: Map<string, ComponentNode>;
  edges: Map<string, Set<string>>;
  entryPoints: Set<string>;
  staticPages: Set<string>;
}

export interface ReactivityInfo {
  signals: Map<string, SignalNode>;
  computed: Map<string, ComputedNode>;
  effects: Set<EffectNode>;
  dependencies: Map<string, Set<string>>;
  isFullyStatic: boolean;
}

export interface SignalNode {
  key: string;
  initialValue: any;
  isConst: boolean;
  usedIn: Set<string>;
}

export interface ComputedNode {
  key: string;
  dependencies: Set<string>;
  canMemoize: boolean;
  purity: 'pure' | 'impure';
}

export interface EffectNode {
  id: string;
  dependencies: Set<string>;
  cleanup: boolean;
}

export interface TemplateNode {
  type: 'element' | 'text' | 'expression' | 'fragment';
  tag?: string;
  attributes?: Map<string, AttributeNode>;
  children?: TemplateNode[];
  textContent?: string;
  expression?: ExpressionNode;
  isStatic: boolean;
  staticHTML?: string;
}

export interface AttributeNode {
  name: string;
  value: string | ExpressionNode;
  isStatic: boolean;
  isEvent: boolean;
}

export interface ExpressionNode {
  raw: string;
  compiled: string;
  dependencies: Set<string>;
  isReactive: boolean;
  type: 'simple' | 'function' | 'complex';
}

export type PrimitiveType =
  | 'List'
  | 'Show'
  | 'Portal'
  | 'Suspense'
  | 'ErrorBoundary';

export interface CompilationContext {
  config: SokudoConfig;
  graph: DependencyGraph;
  output: OutputManifest;
}

export interface OutputManifest {
  pages: Map<string, PageManifest>;
  /** Every JavaScript file. */
  scripts: ScriptManifest[];
  stats: BundleStats;
}

/** dist/manifest.json */
export interface BuildManifest {
  version: string;
  buildTime: string;
  stats: BundleStats;
  /** `scripts` are the files the page loads. */
  pages: (Pick<PageManifest, 'path' | 'isStatic' | 'size' | 'styleHash' | 'csp'> & { scripts: string[] })[];
  scripts: ScriptManifest[];
}

export interface ScriptManifest {
  path: string;
  size: number;
}

export interface PageManifest {
  path: string;
  html: string;
  isStatic: boolean;
  preloads: string[];
  css: string[];
  size: number;
  /** CSP source of the inlined CSS (optimization.inlineCSS). */
  styleHash?: string;
  /** Content-Security-Policy this page works under (optimization.inlineCSS). */
  csp?: string;
}

/** Sizes in bytes, before compression. */
export interface BundleStats {
  totalSize: number;
  jsSize: number;
  cssSize: number;
  htmlSize: number;
  staticPages: number;
  interactivePages: number;
}

export interface SokudoConfig {
  root: string;
  srcDir: string;
  outDir: string;
  publicDir: string;
  pages: {
    dir: string;
  };
  build: {
    minify: boolean;
    /** Write a .map file next to every JavaScript file. Anyone can read your source in them. Default false. */
    sourcemap: boolean;
    /**
     * What an error in a page's server render does. 'error' (default) fails the build.
     * 'warn' leaves an interactive page empty until its script runs, for pages that can
     * only run in a browser.
     */
    ssrErrors?: 'error' | 'warn';
  };
  optimization: {
    /**
     * Put each page's CSS in its HTML instead of a linked file. Saves a round trip
     * before first paint. Off by default: a site that sends its own
     * Content-Security-Policy must also send the generated style hash, or the page
     * shows without styles.
     *
     * - `maxSize`: larger stylesheets stay linked (bytes, default 20480).
     * - `csp`: base policy for the generated `_headers` file (default
     *   `default-src 'self'`), or `false` to write no header.
     */
    inlineCSS: boolean | { maxSize?: number; csp?: string | false };
    /** Write compressed copies (.gz, .br) of files larger than 1 KB. */
    compress: 'gzip' | 'brotli' | 'both' | false;
  };
  devServer: {
    port: number;
    /** Where to listen. Default 'localhost': only this computer. '0.0.0.0' (`--host`) opens it to your network. */
    host?: string;
    /** Other names the server answers to, such as a tunnel's: 'demo.example.com', or '.example.com' with subdomains. */
    allowedHosts?: string[];
    hmr: boolean;
  };
  debug: boolean;
}

export interface BuildResult {
  success: boolean;
  manifest: OutputManifest;
  errors: CompilationError[];
  warnings: CompilationWarning[];
  /** What the build did besides: files it copied or removed, CSS it could not inline. */
  notes: string[];
  duration: number;
}

export interface CompilationError {
  file: string;
  line?: number;
  column?: number;
  message: string;
  code?: string;
  stack?: string;
}

export interface CompilationWarning {
  file: string;
  message: string;
  suggestion?: string;
}

export interface TransformResult {
  code: string;
  map?: string;
  dependencies: string[];
  sideEffects: boolean;
  inferredProps?: ComponentProps[];
}

export interface ComponentProps {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'function' | 'any';
  required: boolean;
  defaultValue?: any;
}

export interface ComponentSlot {
  name: string;
  fallback?: string;
}

// Update ComponentNode to include props and slots
export interface ComponentNode {
  id: string;
  path: string;
  name: string;
  hash: string;
  imports: ImportDeclaration[];
  exports: ExportDeclaration[];
  isStatic: boolean;
  usesState: boolean;
  primitives: Set<PrimitiveType>;
  dependencies: Set<string>;
  styles?: string;
  template?: TemplateNode;
  reactivity: ReactivityInfo;
  size: {
    original: number;
    compiled: number;
    gzipped: number;
  };
  props: Map<string, ComponentProps>; // NEW
  slots: Map<string, ComponentSlot>; // NEW
  children?: ComponentNode[]; // NEW
}

/** What sokudo.config.ts can set. Everything else keeps its default. */
export type UserConfig = {
  [Key in keyof SokudoConfig]?: SokudoConfig[Key] extends object ? Partial<SokudoConfig[Key]> : SokudoConfig[Key];
};

/**
 * Where the project is, when `-c` names a config file somewhere else. The command sets it, and createDefaultConfig in
 * that file reads it, and the two have their own copy of this module.
 */
const PLACE = Symbol.for('sokudo.root');
export const setDefaultRoot = (folder: string) => { (globalThis as any)[PLACE] = folder; };

/** The defaults with the options of `user`. Warns about an option that does not exist or has the wrong type. */
export function createDefaultConfig(user: UserConfig = {}): SokudoConfig {
  const config: SokudoConfig = {
    root: (globalThis as any)[PLACE] ?? process.cwd(),
    srcDir: './src',
    outDir: './dist',
    publicDir: './public',
    pages: { dir: './src/pages' },
    build: { minify: true, sourcemap: false, ssrErrors: 'error' },
    optimization: { inlineCSS: false, compress: 'both' },
    devServer: { port: 3000, host: 'localhost', allowedHosts: [], hmr: true },
    debug: false,
  };
  setOptions(config, user, '');
  // The pages move with the rest of the source.
  if (typeof user.pages?.dir !== 'string') {
    const before = config.pages.dir, dir = `${config.srcDir.replace(/\/+$/, '')}/pages`, at = (folder: string) => path.resolve(config.root, folder);
    // They did not until v0.20.4, so an app that worked has them here. `clean` must not take this folder for output.
    if (at(dir) !== at(before) && fs.existsSync(at(before))) warn(`srcDir is ${shown(config.srcDir)}, but there are pages in ${before}, so those are used. Move them to ${dir}, or set pages.dir to '${before}'.`);
    else config.pages.dir = dir;
  }
  return config;
}

/** Options with a fixed set of values. */
const VALUES: Record<string, unknown[]> = {
  'optimization.compress': ['gzip', 'brotli', 'both', false],
  'build.ssrErrors': ['error', 'warn'],
};
/** What every Content-Security-Policy has at least one of. */
const DIRECTIVE = /(?:^|;)\s*(?:[a-z-]+-src(?:-elem|-attr)?|base-uri|form-action|frame-ancestors|sandbox|report-uri|report-to|trusted-types|require-trusted-types-for|upgrade-insecure-requests|block-all-mixed-content)(?=[\s;]|$)/i;

/**
 * Policies already named. The command reads what createDefaultConfig in the config file returned,
 * and the two have their own copy of this module.
 */
const notPolicies: Set<string> = ((globalThis as any)[Symbol.for('sokudo.notPolicies')] ||= new Set());

const typeName = (value: unknown) => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value);
const shown = (value: unknown) => (typeof value === 'string' ? `'${value}'` : typeof value === 'object' ? typeName(value) : String(value));
const warn = (message: string) => console.warn(`⚠ Config: ${message}`);
const mustBe = (name: string, what: string, got: string) => warn(`${name} must be ${what}, not ${got}. The default is used.`);
const noOption = (name: string, section: string, options: string[]) =>
  warn(`${name} is not an option, so it does nothing. ${section ? `The options in ${section}` : 'The options'} are ${options.join(', ')}.`);

function setOptions(config: Record<string, any>, user: Record<string, any>, section: string) {
  for (const [key, value] of Object.entries(user)) {
    if (value === undefined) continue;
    const name = section + key, expected = typeName(config[key]), values = VALUES[name];
    if (!Object.hasOwn(config, key)) noOption(name, section.slice(0, -1), Object.keys(config));
    else if (name === 'optimization.inlineCSS') config[key] = inlineCss(name, value) ?? config[key];
    else if (values) {
      if (values.includes(value)) config[key] = value;
      else mustBe(name, values.map(shown).join(', ').replace(/, ([^,]+)$/, ' or $1'), shown(value));
    } else if (typeName(value) !== expected) mustBe(name, `of type ${expected}`, typeName(value));
    else if (expected === 'object') setOptions(config[key], value, `${name}.`);
    else config[key] = value;
  }
}

/** The value of optimization.inlineCSS without its mistakes. Nothing if none of it can be used. */
function inlineCss(name: string, value: any): SokudoConfig['optimization']['inlineCSS'] | undefined {
  if (typeof value === 'boolean') return value;
  if (typeName(value) !== 'object') return void mustBe(name, 'true, false or an object with maxSize and csp', shown(value));
  const { maxSize, csp, ...others } = value, options: { maxSize?: number; csp?: string | false } = {};
  for (const key of Object.keys(others)) noOption(`${name}.${key}`, name, ['maxSize', 'csp']);
  if (typeof maxSize === 'number') options.maxSize = maxSize;
  else if (maxSize !== undefined) mustBe(`${name}.maxSize`, 'of type number', typeName(maxSize));
  if (typeof csp === 'string' || csp === false) options.csp = csp;
  else if (csp !== undefined) mustBe(`${name}.csp`, 'a policy or false', shown(csp));
  // It is used as it is: the default can be stricter than what the site needs.
  if (typeof csp === 'string' && !DIRECTIVE.test(csp) && !notPolicies.has(csp) && notPolicies.add(csp)) warn(`${name}.csp is ${shown(csp)}, which is not a Content-Security-Policy, so browsers ignore it. An example: "default-src 'self'".`);
  return options;
}
