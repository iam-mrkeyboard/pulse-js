# System architecture

**Status** Skeleton: headings only. Content is written in step 3 of the docs plan.

## Overview

_Diagram: `.pulse` source → compiler → Bun build and SSR → `dist/` → browser runtime._

## Packages

_`packages/sokudo`, `create-sokudo`, `vscode-extension`, `apps/docs`, `examples`, `benchmarks`._

## Compiler

_Parsing, template transform, component emit, CSS scoping._

## Build

_Dependency graph, page classification, bundling, SSR, CSS, compression, cleanup._

## Runtime

_Core, DOM, List, Show, hydration modules and what each page loads._

## Dev server

_Routes, module serving, reload channel._
