import './fmt.js'; import App from './App.svelte'; import { mount } from 'svelte'; import { start } from './bench.js'; mount(App, { target: document.body }); start(window.app);
