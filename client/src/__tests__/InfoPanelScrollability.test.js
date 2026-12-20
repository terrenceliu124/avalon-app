// CSS guardrails for the bottom sheet. Actual scrolling and tab interactions
// run in Chrome via e2e/info-panel.e2e.js.
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(__dirname, '../styles.css'), 'utf-8');

/** Return all declaration text for every occurrence of a CSS selector. */
function getDeclarations(selector) {
  const escaped = selector.replace(/\./g, '\\.').replace(/[[\]]/g, '\\$&');
  const re = new RegExp(escaped + '\\s*\\{([^}]+)\\}', 'g');
  let out = '';
  let m;
  while ((m = re.exec(css)) !== null) out += ' ' + m[1];
  return out;
}

/** True if `prop: value` (ignoring extra whitespace) appears in declarations. */
function has(decls, prop, value) {
  return new RegExp(prop + '\\s*:\\s*' + value, 'i').test(decls);
}

// ─── .info-overlay-card ───────────────────────────────────────────────────────

describe('.info-overlay-card', () => {
  const d = getDeclarations('.info-overlay-card');

  it('is a flex column', () => {
    expect(has(d, 'display', 'flex')).toBe(true);
    expect(has(d, 'flex-direction', 'column')).toBe(true);
  });

  it('has max-height to bound the panel', () => {
    expect(d).toMatch(/max-height/);
  });
});

// ─── .info-panel-header ───────────────────────────────────────────────────────

describe('.info-panel-header', () => {
  const d = getDeclarations('.info-panel-header');

  it('does not grow/shrink (flex-shrink: 0)', () => {
    expect(has(d, 'flex-shrink', '0')).toBe(true);
  });
});

// ─── .info-panel-body ─────────────────────────────────────────────────────────

describe('.info-panel-body', () => {
  const d = getDeclarations('.info-panel-body');

  it('owns the vertical scroll area below the fixed header', () => {
    expect(has(d, 'overflow-y', '(?:auto|scroll)')).toBe(true);
  });

  it('has flex: 1 to fill remaining height in parent', () => {
    // flex: 1 is shorthand; also accept explicit flex-grow: 1
    expect(has(d, 'flex', '1') || has(d, 'flex-grow', '1')).toBe(true);
  });

  it('has min-height: 0 to allow flex shrinking', () => {
    expect(has(d, 'min-height', '0')).toBe(true);
  });
});
