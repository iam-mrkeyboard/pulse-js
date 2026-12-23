// ============================================================================
// FILE: src/bundler/compiler/scope-css.ts
// Keeps a component's CSS on the elements of its own template.
//
// The compiler puts the component's scope class on each of those elements, and every
// selector here ends in it: `.card p` becomes `.card p.s-1a2b3c`. An element of a child
// component has another class, or none, so no rule can reach it by accident.
// ============================================================================

import { transform } from 'lightningcss';
import type { CustomAtRules, Declaration, Location, Selector, SelectorComponent, Visitor } from 'lightningcss';
import { SourceError } from './errors';

export interface ScopedCss {
  css: string;
  /** A rule needs the scope class, so the elements must have it. */
  usesScope: boolean;
  /** Names of the animations defined here. They get the scope too. */
  keyframes: Set<string>;
  /** CSS that is probably a mistake, with its place. */
  warnings: SourceError[];
}

const version = (major: number, minor = 0) => (major << 16) | (minor << 8);
/**
 * The browsers Lightning CSS writes for: Baseline Widely Available at the end of 2026, so
 * versions from mid-2024. Without any, it drops prefixes that Safari needs, and merges
 * `animation-timeline` into `animation`, which no browser accepts.
 */
export const BROWSERS = { chrome: version(125), edge: version(125), firefox: version(126), safari: version(17, 5), ios_saf: version(17, 5) };

/** `@keyframes -global-fade` defines `fade` for the whole page. */
const GLOBAL_NAME = '-global-';

export function scopeCss(source: string, scope: string): ScopedCss {
  const keyframes = new Set<string>();
  let usesScope = false, code = source;
  /** In this mode Lightning CSS understands :global(). The pattern leaves every name as it is. */
  const run = (visitor: Visitor<CustomAtRules>) => transform({ filename: 'component.css', code: Buffer.from(code), targets: BROWSERS, cssModules: { pattern: '[local]' }, visitor });
  const place = ({ line, column }: Location) => {
    const lines = source.split(/(?<=\r\n|\n|\f|\r(?!\n))/);
    return Math.min(lines.slice(0, line - 1).join('').length + column - 1, source.length);
  };
  try {
    /** Where an animation is defined, and its name in the page. It can be used before that. */
    const defined: [at: number, name: string][] = [];
    const { warnings } = run({
      Rule: {
        keyframes({ value: { name: { value: name }, loc } }) {
          const isGlobal = name.startsWith(GLOBAL_NAME);
          if (!isGlobal) keyframes.add(name);
          defined.push([place({ line: loc.line + 1, column: loc.column }), isGlobal ? name.slice(GLOBAL_NAME.length) : `${name}-${scope}`]);
        },
      },
      Selector(selector) {
        usesScope ||= scopeSelector(selector, scope) !== undefined;
      },
    });
    for (const [at, name] of defined.reverse()) {
      code = code.slice(0, at) + code.slice(at).replace(/^(@[\w-]+(?:\s|\/\*[^]*?\*\/)*)("[^"]*"|'[^']*'|[^\s{/]+)/, (_, rule) => `${rule} ${JSON.stringify(name)}`);
    }
    const css = run({ Selector: (selector) => scopeSelector(selector, scope), Declaration: animations(keyframes, scope) }).code.toString().trim();
    return { css, usesScope, keyframes, warnings: warnings.map(({ message, loc }) => new SourceError(`the CSS has a mistake: ${message}`, place(loc), 'style')) };
  } catch (error: any) {
    if (!error.loc) throw new SourceError(`the CSS has something Sokudo cannot scope: ${error.message}`, undefined, 'style');
    const message = /CSS module class/.test(error.message) ? 'write the selector inside the parentheses: :global(.name)' : error.message;
    throw new SourceError(`the CSS is not valid: ${message}`, place(error.loc), 'style');
  }
}

/** Declarations of a `style` attribute, which can use the component's animations. */
export function scopeDeclarations(declarations: string, keyframes: Set<string>, scope: string): string {
  if (!keyframes.size || !/animation/i.test(declarations)) return declarations;
  const code = Buffer.from(`a{${declarations}}`);
  const css = transform({ filename: 'style.css', code, minify: true, targets: BROWSERS, visitor: { Declaration: animations(keyframes, scope) } }).code.toString();
  return css.slice(css.indexOf('{') + 1, css.lastIndexOf('}'));
}

/** Add the scope class to the last element a selector names, which is the one it styles. Nothing when there is no such element. */
function scopeSelector(selector: Selector, scope: string): Selector | undefined {
  let end = selector.length;
  for (let i = selector.length - 1; i >= -1; i--) {
    if (i >= 0 && selector[i].type !== 'combinator') continue;
    const compound = selector.slice(i + 1, end);
    // In a nested rule, & is an element of the rule around it.
    if (compound.some((part) => part.type === 'nesting') || compound.some(isDocument)) return;
    if (!isGlobal(compound)) {
      const pseudo = compound.findIndex((part) => part.type === 'pseudo-class' || part.type === 'pseudo-element');
      const at = pseudo < 0 ? end : i + 1 + pseudo;
      return [...selector.slice(0, at), { type: 'class', name: scope }, ...selector.slice(at)];
    }
    end = i;
  }
}

/** `html`, `body` and `:root` are never part of a component. */
const isDocument = (part: SelectorComponent) => (part.type === 'type' ? /^(html|body)$/i.test(part.name) : part.type === 'pseudo-class' && part.kind === 'root');

/** `:global(.a)`, also with a state such as `:hover`. In `.b:global(.a)` the element is the component's. */
const isGlobal = (compound: Selector) => compound.some((part) => part.type === 'pseudo-class' && part.kind === 'global')
  && compound.every((part) => part.type === 'pseudo-class' || part.type === 'pseudo-element');

/** Point `animation` and `animation-name` at the renamed animations. */
function animations(keyframes: Set<string>, scope: string) {
  const visit = (declaration: Declaration) => {
    let renamed = false;
    const rename = (name: { type: string; value?: unknown }) => {
      if (typeof name.value !== 'string' || !keyframes.has(name.value)) return;
      name.value += `-${scope}`;
      renamed = true;
    };
    if (declaration.property === 'animation') declaration.value.forEach((animation) => rename(animation.name));
    else if (declaration.property === 'animation-name') declaration.value.forEach(rename);
    else if (declaration.property === 'unparsed') {
      // With a var() in it, the value is only a row of tokens.
      for (const { type, value } of declaration.value.value) if (type === 'token' && (value.type === 'ident' || value.type === 'string')) rename(value);
      // Lightning CSS writes null for what is not there, and does not read it back.
      if (renamed) return JSON.parse(JSON.stringify(declaration, (_, value) => value ?? undefined));
    }
    return renamed ? declaration : undefined;
  };
  return { animation: visit, 'animation-name': visit };
}
