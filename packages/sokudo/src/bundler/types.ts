// ============================================================================
// FILE: src/bundler/types.ts - FIXED VERSION
// ============================================================================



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
  islands: Set<string>;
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
  cache: CompilationCache;
}

export interface OutputManifest {
  runtime: {
    core: string;
    primitives: Map<string, string>;
    size: number;
  };
  islands: Map<string, IslandManifest>;
  pages: Map<string, PageManifest>;
  assets: Map<string, AssetManifest>;
  stats: BundleStats;
}

export interface IslandManifest {
  id: string;
  path: string;
  code: string;
  dependencies: string[];
  primitives: PrimitiveType[];
  size: number;
  isPreloaded: boolean;
}

export interface PageManifest {
  path: string;
  html: string;
  islands: string[];
  isStatic: boolean;
  preloads: string[];
  css: string[];
  size: number;
  /** CSP source of the inlined CSS (optimization.inlineCSS). */
  styleHash?: string;
  /** Content-Security-Policy this page works under (optimization.inlineCSS). */
  csp?: string;
}

export interface AssetManifest {
  path: string;
  hash: string;
  size: number;
  type: 'css' | 'js' | 'json' | 'other';
}

export interface BundleStats {
  totalSize: number;
  jsSize: number;
  cssSize: number;
  htmlSize: number;
  staticPages: number;
  interactivePages: number;
  islands: number;
  cacheableSize: number;
}

export interface CompilationCache {
  components: Map<string, CachedComponent>;
  templates: Map<string, string>;
  styles: Map<string, string>;
  hits: number;
  misses: number;
}

export interface CachedComponent {
  hash: string;
  compiled: string;
  timestamp: number;
}

// FIXED: Make all properties required with defaults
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

/** The defaults with the options of `user`. Warns about an option that does not exist or has the wrong type. */
export function createDefaultConfig(user: UserConfig = {}): SokudoConfig {
  const config: SokudoConfig = {
    root: process.cwd(),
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
  return config;
}

/** Options that also take a value of another type than their default. */
const ALSO: Record<string, (value: unknown) => boolean> = {
  'optimization.inlineCSS': (value) => typeof value === 'object',
  'optimization.compress': (value) => value === false,
};
const typeName = (value: unknown) => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value);

function setOptions(config: Record<string, any>, user: Record<string, any>, section: string) {
  for (const [key, value] of Object.entries(user)) {
    if (value === undefined) continue;
    const name = section + key, expected = typeName(config[key]);
    if (!Object.hasOwn(config, key)) {
      console.warn(`⚠ Config: ${name} is not an option, so it does nothing. ${section ? `The options in ${section.slice(0, -1)}` : 'The options'} are ${Object.keys(config).join(', ')}.`);
    } else if (typeName(value) !== expected && !ALSO[name]?.(value)) {
      console.warn(`⚠ Config: ${name} must be of type ${expected}, not ${typeName(value)}. The default is used.`);
    } else if (expected === 'object') setOptions(config[key], value, `${name}.`);
    else config[key] = value;
  }
}
