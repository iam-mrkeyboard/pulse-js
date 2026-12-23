
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { delegate } from '../src/runtime/dom';

describe('Sokudo Integration Tests', () => {
  let container: HTMLDivElement;
  let originalAddEventListener: any;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    // Note: Global event delegation attaches to document, which persists.
    // We rely on the dom.ts side-effect that attaches listeners once.
  });

  afterEach(() => {
    document.body.removeChild(container);
  });

  test('Should handle global event delegation', async () => {
    let clicked = false;
    const handleClick = () => { clicked = true; };
    // Ensure listeners on this document (idempotent; covers import-during-SSR).
    delegate(['click']);

    // Manual setup simulating compiler output
    const btn = document.createElement('button');
    btn.setAttribute('data-on-click', 'handleClick');
    container.appendChild(btn);

    // Attach handler to root (simulating component root)
    (container as any).__pulseHandlers = { handleClick };

    // Trigger click
    btn.click();

    // We need to wait for microtask? Events are sync usually.
    await new Promise(r => setTimeout(r, 10));

    // Note: This test relies on dom.ts having attached the global listener.
    // Since dom.ts runs as side effect on import, it should work if imported.
    expect(clicked).toBe(true);
  });
});
