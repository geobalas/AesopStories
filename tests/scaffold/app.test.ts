import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/ui/app';

describe('app shell', () => {
  it('renders the title', () => {
    expect(renderToStaticMarkup(createElement(App))).toContain('Story Graph');
  });
});
