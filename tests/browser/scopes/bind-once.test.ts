import { describe, expect, it, vi } from 'vite-plus/test';
import { mount, nextFrame } from '../helpers/mount';

describe('binding inserted markup', () => {
  it('binds an element once when the observer visits it twice', async () => {
    let inits = 0;
    let clicks = 0;
    const { root, $ } = await mount('<div data-rz-scope="s"><section></section></div>', {
      scopes: {
        s: () => ({
          init: () => inits++,
          hit: () => clicks++,
        }),
      },
    });

    // The parent and its child arrive in separate mutation records, so the observer
    // reaches the button once through the parent's mount and once for its own record.
    const box = document.createElement('div');
    root.querySelector('section')!.append(box);
    box.innerHTML = '<button data-rz-on="ready: init, click: hit"></button>';
    await nextFrame();
    $('button').click();

    expect(inits).toBe(1);
    expect(clicks).toBe(1);
  });

  it('warns once about a network directive when the observer visits it twice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount('<section></section>');

    const box = document.createElement('div');
    $('section').append(box);
    box.innerHTML = '<button data-rz-fetch=""></button>';
    await nextFrame();

    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('at least one trigger is required'),
      $('button'),
    );
  });
});
