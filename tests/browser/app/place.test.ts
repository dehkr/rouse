import { describe, expect, it, vi } from 'vite-plus/test';
import type { PlacePosition } from '../../../src/core/constants';
import { mount } from '../helpers/mount';

describe('app.place', () => {
  it('matches positions case-insensitively', async () => {
    const { app, $ } = await mount(`<ul id="log"><li>first</li></ul>`);
    const placed = app.place('#log', 'afterBegin' as PlacePosition, '<li>entry</li>');
    expect(placed).toBe(true);
    expect($('#log').firstElementChild?.textContent).toBe('entry');
  });

  it.each([
    ['a misspelled position', 'afterbgin'],
    ['a selector', '#log'],
    ['HTML', '<li>entry</li>'],
  ])('places nothing and returns false for %s as the position', async (_, position) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app, $ } = await mount(`<ul id="log"><li>first</li></ul>`);
    const placed = app.place('#log', position as PlacePosition, '<li>entry</li>');
    expect(placed).toBe(false);
    expect($('#log').innerHTML).toBe('<li>first</li>');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
