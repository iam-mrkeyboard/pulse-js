// ============================================================================
// FILE: src/bundler/compiler/errors.ts
// Unified Error System
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { isComponentFile } from '../component-files';

// ----------------------------------------------------------------------------
// Part 1: Strict Result Pattern & Base CompilationError (from v2)
// ----------------------------------------------------------------------------

export type Result<T, E> = Ok<T> | Err<E>;

export class Ok<T> {
  constructor(public value: T) { }

  isOk(): this is Ok<T> { return true; }
  isErr(): this is Err<any> { return false; }
}

export class Err<E> {
  constructor(public error: E) { }

  isOk(): this is Ok<any> { return false; }
  isErr(): this is Err<E> { return true; }
}

export type CodeLine = {
  content: string;
  isError: boolean;
  lineNo: number;
  column?: number;
  hint?: string;
};

export type CodeFrame = {
  start: number;
  lines: CodeLine[];
};

export interface ValidationWarning {
  code: string;
  message: string;
  location?: { line: number; column: number };
}

export interface CompilationErrorOptions {
  message: string;
  code: string;
  file: string;
  title?: string;
  location?: { line: number; column: number };
  suggestion?: string;
  originalError?: Error;
  source?: string; // For code frame generation
}

export class CompilationError extends Error {
  public code: string;
  public file: string;
  public title: string;
  public location?: { line: number; column: number };
  public suggestion?: string;
  public originalError?: Error;
  public codeFrame?: CodeFrame;

  constructor(options: CompilationErrorOptions) {
    super(options.message);
    this.name = 'CompilationError';
    this.code = options.code;
    this.file = options.file;
    this.title = options.title || 'Compilation Error';
    this.location = options.location;
    this.suggestion = options.suggestion;
    this.originalError = options.originalError;

    if (options.source && options.location) {
      this.codeFrame = this.generateCodeFrame(options.source, options.location);
    }
  }

  private generateCodeFrame(source: string, loc: { line: number; column: number }): CodeFrame {
    const lines = source.split('\n');
    const startLine = Math.max(0, loc.line - 3);
    const endLine = Math.min(lines.length - 1, loc.line + 2);

    const frameLines: CodeLine[] = [];
    for (let i = startLine; i <= endLine; i++) {
      frameLines.push({
        content: lines[i],
        lineNo: i + 1,
        isError: i + 1 === loc.line,
        column: i + 1 === loc.line ? loc.column : undefined,
        hint: i + 1 === loc.line ? 'Error occurred here' : undefined
      });
    }

    return {
      start: startLine + 1,
      lines: frameLines
    };
  }
}

export class InvalidStructureError extends CompilationError {
  constructor(options: { file: string; suggestion: string; example: string }) {
    super({
      message: 'Invalid component structure',
      code: 'INVALID_STRUCTURE',
      title: 'Structural Error',
      file: options.file,
      suggestion: `${options.suggestion}\nExample:\n${options.example}`
    });
  }
}

export class ParseError extends CompilationError {
  constructor(options: { original: Error; source: any; suggestions?: string[] }) {
    // Determine location from original error if possible
    const loc = (options.original as any).loc || { line: 1, column: 0 };

    super({
      message: options.original.message,
      code: 'PARSE_ERROR',
      title: 'Parsing Failed',
      file: options.source.file || 'unknown', // Need to pass file path
      location: loc,
      originalError: options.original,
      suggestion: options.suggestions?.join('\n')
    });
  }
}

export class ForbiddenPatternError extends CompilationError {
  constructor(patterns: string[], file: string) {
    super({
      message: `Forbidden patterns found: ${patterns.join(', ')}`,
      code: 'FORBIDDEN_PATTERN',
      title: 'Forbidden Pattern',
      file,
      suggestion: 'Remove usage of forbidden patterns / regex based style hacks.'
    });
  }
}

// ----------------------------------------------------------------------------
// Part 2: Specific Component Errors (from legacy/v1)
// ----------------------------------------------------------------------------

export class ComponentPropsError extends Error {
  constructor(
    public componentName: string,
    public validationErrors: string[],
    public parentFile: string,
    public node?: any,
  ) {
    super(`Props validation failed for component <${componentName}>`);
    this.name = 'ComponentPropsError';
  }

  toDevError(): import('../../server/error-overlay').DevError {
    const suggestions = this.generateSuggestions();

    return {
      type: 'compile',
      file: this.parentFile,
      message: this.getMessage(),
      suggestion: suggestions,
      line: this.node?.line,
      column: this.node?.column,
    };
  }

  private getMessage(): string {
    return `Component <${this.componentName}> has the following prop errors:\n${this.validationErrors.map((e) => `  • ${e}`).join('\n')}`;
  }

  private generateSuggestions(): string {
    const suggestions: string[] = [];

    for (const error of this.validationErrors) {
      if (error.includes('Missing required prop')) {
        const propName = error.split(':')[1]?.trim();
        suggestions.push(
          `Add the ${propName} prop: <${this.componentName} ${propName}={value} />`,
        );
      } else if (error.includes('Unknown prop')) {
        suggestions.push(
          `Check the component's prop definitions in its source file`,
        );
      } else if (error.includes('Invalid type')) {
        suggestions.push(`Ensure the prop value matches the expected type`);
      }
    }

    return suggestions.length > 0
      ? suggestions.join('\n')
      : 'Check the component definition for valid props';
  }
}

export class ComponentImportError extends Error {
  constructor(
    public componentName: string,
    public importPath: string,
    public parentFile: string,
  ) {
    super(`Failed to import component: ${componentName} from ${importPath}`);
    this.name = 'ComponentImportError';
  }

  toDevError(): import('../../server/error-overlay').DevError {
    return {
      type: 'compile',
      file: this.parentFile,
      message: `Cannot find component: ${this.componentName}`,
      suggestion: `Check if the file exists at: ${this.importPath}\nMake sure the path is correct and the file ends in .soku`,
    };
  }
}

// ----------------------------------------------------------------------------
// Part 3: Errors at a place in a component
// ----------------------------------------------------------------------------

export type Section = 'script' | 'template' | 'style';

/** An error at an offset in a component's script, template or style. `locateError` says where that is in the file. */
export class SourceError extends Error {
  constructor(message: string, readonly at?: number, readonly section: Section = 'template') {
    super(message.startsWith('Sokudo Error') ? message : `Sokudo Error: ${message}`);
  }
}

/** The path of a file as messages show it. */
export function shownPath(file: string): string {
  const relative = path.relative(process.cwd(), file);
  return relative.startsWith('..') ? file : relative;
}

/** The error with the file, line and column in it. `offsetIn` turns an offset in a section into one in the file. */
export function locateError(error: unknown, file: string, source: string, offsetIn: (section: Section, at: number) => number): unknown {
  if (!(error instanceof SourceError)) return error;
  const shown = shownPath(file);
  if (error.at === undefined) return new CompilationError({ message: `${error.message} (${shown})`, code: 'COMPILE_ERROR', file, originalError: error, source });
  const before = source.slice(0, offsetIn(error.section, error.at)).split('\n');
  const location = { line: before.length, column: before[before.length - 1].length + 1 };
  return new CompilationError({
    message: `${error.message} (${shown}:${location.line}:${location.column})`, code: 'COMPILE_ERROR', file, originalError: error, source, location,
  });
}

/** Where a file has `text` for the first time. */
export function findLine(file: string, text: string): { line: number; column: number } | undefined {
  const lines = fs.readFileSync(file, 'utf8').split('\n'), i = lines.findIndex((line) => line.includes(text));
  return i < 0 ? undefined : { line: i + 1, column: lines[i].indexOf(text) + 1 };
}

/** What Bun found while it bundled. */
interface BunProblem {
  message: string;
  position?: { file: string; line: number; column: number; lineText: string } | null;
}

/**
 * The reasons why Bun.build failed, with the file, line and column where Bun has them. In a component
 * it names a place in the compiled code, so the text of that line is looked up in the source.
 */
export function bundleProblems(problems: BunProblem[], root: string): { file?: string; message: string }[] {
  const found = problems.map(({ message, position }) => {
    // Our own errors have their place in the message.
    const own = / \((.+?):\d+:\d+\)$/.exec(message)?.[1];
    if (own || !position?.file || !fs.existsSync(position.file)) return { file: own, message };
    const file = path.relative(root, position.file), text = position.lineText.trim();
    let { line, column } = position;
    if (isComponentFile(file)) {
      const found = text ? findLine(position.file, text) : undefined;
      if (!found) return { file, message };
      column += found.column - 1 - position.lineText.indexOf(text);
      line = found.line;
    }
    return { file, message: `${message} (${file}:${line}:${column})` };
  });
  // Bun 1.4 gives the same one twice for `export … from`.
  return found.filter(({ message }, i) => found.findIndex((other) => other.message === message) === i);
}
