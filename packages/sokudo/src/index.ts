// ============================================================================
// FILE: src/index.ts
// Main entry point for Sokudo framework
// ============================================================================

// Build
export { SokudoBundler, build } from './bundler/index';
export { DependencyAnalyzer } from './bundler/dependency-analyzer';
export { Compressor } from './bundler/compressor';

// Compiler (.pulse single-file components -> ES modules; used by dev + build)
export { ComponentCompiler, TemplateTransformer } from './compiler/index';

// Types
export type {
  SokudoConfig,
  UserConfig,
  ComponentNode,
  DependencyGraph,
  BuildResult,
  ReactivityInfo,
  TemplateNode,
  CompilationContext,
  OutputManifest,
  BuildManifest,
  PageManifest,
  TransformResult,
} from './bundler/types';

export { createDefaultConfig } from './bundler/types';

// Runtime exports (for user code)
export * from './runtime/index';

// Server exports
export { DevServer } from './server/dev-server';
export { SSRRenderer } from './server/ssr';
export { HMRManager } from './server/hmr';

// Version
export { VERSION } from './version';
