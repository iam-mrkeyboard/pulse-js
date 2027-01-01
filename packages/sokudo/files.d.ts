/**
 * Types for importing files that are not code: `import logo from './logo.png'` gives its URL.
 * Add "sokudo/files" to `types` in tsconfig.json.
 */
declare module '*.css' { const text: string; export default text; }
declare module '*.png' { const url: string; export default url; }
declare module '*.jpg' { const url: string; export default url; }
declare module '*.jpeg' { const url: string; export default url; }
declare module '*.gif' { const url: string; export default url; }
declare module '*.webp' { const url: string; export default url; }
declare module '*.avif' { const url: string; export default url; }
declare module '*.svg' { const url: string; export default url; }
declare module '*.ico' { const url: string; export default url; }
declare module '*.woff' { const url: string; export default url; }
declare module '*.woff2' { const url: string; export default url; }
declare module '*.ttf' { const url: string; export default url; }
declare module '*.otf' { const url: string; export default url; }
declare module '*.mp3' { const url: string; export default url; }
declare module '*.mp4' { const url: string; export default url; }
declare module '*.webm' { const url: string; export default url; }
declare module '*.pdf' { const url: string; export default url; }
