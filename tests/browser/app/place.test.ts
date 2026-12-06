import { describe, expect, it, vi } from 'vite-plus/test';
import type { PlacePosition } from '../../../src/core/constants';
import { mount } from '../helpers/mount';

describe('app.place', () => {
  it('matches positions case-insensitively', async () => {
    const { app, $ } = await mount(`<ul id="log"><li>first</li></ul>`);
    const placed = app.place('#log', '<li>entry</li>', {
      position: 'afterBegin' as PlacePosition,
    });
    expect(placed).toBe(true);
    expect($('#log').firstElementChild?.textContent).toBe('entry');
  });

  it('places nothing and returns false for an unknown position', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app, $ } = await mount(`<ul id="log"><li>first</li></ul>`);
    const placed = app.place('#log', '<li>entry</li>', {
      position: 'afterbgin' as PlacePosition,
    });
    expect(placed).toBe(false);
    expect($('#log').innerHTML).toBe('<li>first</li>');
    expect(warn).toHaveBeenCalledOnce();
  });
});
