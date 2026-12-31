import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import syntaxHighlight from '@11ty/eleventy-plugin-syntaxhighlight';
import { IdAttributePlugin } from '@11ty/eleventy';
import { transform } from 'esbuild';

// Sidebar group labels, keyed by the id of the section that starts each group.
// Later sections join the group above them.
const NAV_GROUPS = {
  introduction: 'Getting started',
  syntax: 'Markup',
  reactivity: 'State & rendering',
  'fetch-requests': 'Networking',
  'multiple-apps': 'Reference',
};

export default function (eleventyConfig) {
  eleventyConfig.addPlugin(syntaxHighlight, {
    init({ Prism }) {
      Prism.languages['event-stream'] = {
        comment: /^:.*/m,
        keyword: /^(?:data|event|id|retry)(?=:)/m,
      };
    },
  });
  eleventyConfig.addPlugin(IdAttributePlugin);

  eleventyConfig.addTransform('plugin-marker-title', (content, outputPath) => {
    if (!outputPath?.endsWith('.html')) {
      return content;
    }
    return content.replace(
      /<em>(sync|sse)<\/em>/g,
      (_, name) => `<em title="Requires the ${name} plugin">${name}</em>`,
    );
  });

  // Fills the sidebar from the page's headings, once IdAttributePlugin has given them ids
  eleventyConfig.addTransform('section-nav', (content, outputPath) => {
    if (!outputPath?.endsWith('.html')) {
      return content;
    }
    const groups = [];
    const unmatched = new Set(Object.keys(NAV_GROUPS));
    for (const [, tag, id, html] of content.matchAll(/<(h[23]) id="([^"]+)">(.*?)<\/\1>/gs)) {
      const link = `<a href="#${id}">${html.replace(/<[^>]+>/g, '')}</a>`;
      if (tag === 'h3') {
        groups.at(-1)?.sections.at(-1)?.subs.push(`<li>${link}</li>`);
        continue;
      }
      if (unmatched.delete(id)) {
        groups.push({ label: NAV_GROUPS[id], sections: [] });
      }
      if (!groups.length) {
        throw new Error(`Section "${id}" comes before the first group in NAV_GROUPS.`);
      }
      groups.at(-1).sections.push({ link, subs: [] });
    }
    if (unmatched.size) {
      throw new Error(`NAV_GROUPS has no matching section for: ${[...unmatched].join(', ')}`);
    }
    const nav = groups.map(({ label, sections }, i) => {
      const items = sections.map(
        ({ link, subs }) =>
          `<li>${link}${subs.length ? `<ul>${subs.join('')}</ul>` : ''}</li>`,
      );
      return `<p id="nav-group-${i}">${label}</p><ul aria-labelledby="nav-group-${i}">${items.join('')}</ul>`;
    });
    return content.replace('<!-- section-nav -->', () => nav.join(''));
  });

  // Links each heading to itself, so readers can copy a link to any section
  eleventyConfig.addTransform('heading-links', (content, outputPath) => {
    if (!outputPath?.endsWith('.html')) {
      return content;
    }
    return content.replace(
      /<(h[2-4]) id="([^"]+)">(.*?)<\/\1>/gs,
      (_, tag, id, html) => `<${tag} id="${id}"><a href="#${id}">${html}</a></${tag}>`,
    );
  });

  // Provide defaults via global data so index.md stays clean Markdown for LLM/agent consumption
  eleventyConfig.addGlobalData('layout', 'base.njk');

  // Serve the raw source for agents
  eleventyConfig.addPassthroughCopy({ 'docs/index.md': 'index.md' });
  eleventyConfig.addPassthroughCopy('docs/llms.txt');
  eleventyConfig.addPassthroughCopy('docs/assets');
  eleventyConfig.addPassthroughCopy('docs/favicon.svg');

  // Enforce UTF-8 headers to prevent character corruption (e.g., arrow symbols) on raw text responses
  eleventyConfig.addPassthroughCopy({ 'docs/_headers': '_headers' });

  // Transpile TypeScript scopes to ESM without bundling, preserving import specifiers.
  // `rousejs` resolves through the package's own exports in tsc and through the import
  // map in base.njk in the browser, so every module shares one copy of Rouse.
  eleventyConfig.addWatchTarget('docs/scopes/');
  eleventyConfig.on('eleventy.before', async ({ directories }) => {
    const outDir = join(directories.output, 'scopes');
    await mkdir(outDir, { recursive: true });
    const files = (await readdir('docs/scopes')).filter((f) => f.endsWith('.ts'));
    await Promise.all(
      files.map(async (file) => {
        const source = await readFile(join('docs/scopes', file), 'utf8');
        const { code } = await transform(source, { loader: 'ts', format: 'esm' });
        await writeFile(join(outDir, file.replace(/\.ts$/, '.js')), code);
      }),
    );
  });
}

export const config = {
  dir: { input: 'docs', output: '_site' },
  markdownTemplateEngine: false,
};
