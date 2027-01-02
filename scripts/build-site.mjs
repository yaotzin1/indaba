/**
 * Builds the documentation site that GitHub Pages serves (.github/workflows/pages.yml).
 *
 *   node scripts/build-site.mjs            render docs/ and site/ into _site/
 *   node scripts/build-site.mjs --check    every page of docs/ is in the site's navigation (no node_modules needed)
 *
 * The site is docs/, not a copy of it: every Markdown page under docs/ is a page of the site, so the rule that
 * documentation moves with the change (workflow.ai.yml, architectural rules) keeps the site current too. The
 * landing page, the template, the styles and the animated illustration live in site/. A page added to docs/
 * must be named in PAGES (with its group) or in UNLISTED (with the reason), or --check fails the commit; that
 * is what stops a page from existing in the repository and missing from the site.
 *
 * Links: `x.md` becomes `x.html`, `assets/...` is copied as is, and a link that leaves docs/ (`../specs/`,
 * `../CONTRIBUTING.md`, `../examples/`) points at the file on GitHub, so nothing on the site is a dead link.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(ROOT, '_site');
export const REPO = 'https://github.com/yaotzin1/indaba';
export const SITE_URL = 'https://yaotzin1.github.io/indaba/';

/** The navigation, in order. `file` is relative to docs/; `blurb` is the line shown beside the link in the tiles. */
export const PAGES = [
    {
        group: 'Start here',
        items: [
            { file: 'positioning.md', label: 'What Indaba is', blurb: 'Who it is for, and what it is not' },
            { file: 'getting-started.md', label: 'Getting started', blurb: 'Install, a first run, the commands' },
            { file: 'using-the-alpha.md', label: 'Using the alpha', blurb: 'API, ACP or CLI: which transport, when' },
            { file: 'cookbook-tutorial.md', label: 'Tutorial: get the best result', blurb: 'A guided tutorial for new users: what to write in the idea, rules, specs and skills, how to check them, and how to fix a bad result' },
            { file: 'playbook.md', label: 'Playbook', blurb: 'Recipes for each way of working: check, plan, run, watch, the board, debates' },
        ],
    },
    {
        group: 'Cookbooks and tutorials',
        items: [
            { file: 'cookbook-review.md', label: 'Review every commit and PR', blurb: 'A real team review of a large pull request, then an agent on each commit and each pull request' },
            { file: 'review-benchmark.md', label: 'PR review benchmark', blurb: 'One reviewer against four multi-agent setups on five real pull requests: what each found, what it cost, and what broke' },
            { file: 'cookbook-quick-start.md', label: 'Idea to tested app', blurb: 'Write a few sentences; agents debate them and build a tested app with its spec, skills and AGENTS.md' },
            { file: 'cookbook-spec-first.md', label: 'Spec-driven by hand', blurb: 'You write the specs; agents review each spec and its code, then the process is kept as a workflow.ai.yml' },
            { file: 'cookbook-crud.md', label: 'CRUD, step by step', blurb: 'Every stage explained: spec-kit, AGENTS.md, a project skill, tests first, three gates, review' },
            { file: 'cookbook-stages.md', label: 'What each stage produces', blurb: 'The files that appear after each stage of a run, with real excerpts, where your code is, and how to watch the run' },
            { file: 'cookbook-spec-first-tutorial.md', label: 'Tutorial: every spec, step by step', blurb: 'The constitution, AGENTS.md and four specs word for word (login, list, contact window, export), with the commands' },
            { file: 'security-audit.md', label: 'Security audit of many repositories', blurb: 'Read-only agents that debate findings, one run per repository, what a finding must show to count, and what the audit cannot see' },
        ],
    },
    {
        group: 'Workflows and reference',
        items: [
            { file: 'cli.md', label: 'Command line', blurb: 'Every command and option, with the exit codes' },
            { file: 'workflow-format.md', label: 'Workflow format', blurb: 'Every field, guards, retries, MCP servers' },
            { file: 'parallel-steps.md', label: 'Parallel steps', blurb: 'Steps at the same time: when it helps, how to turn it on, what it costs' },
            { file: 'runners.md', label: 'Runners and environment', blurb: 'API, CLI or ACP and what each can do, what each runner needs, environment variables, permission levels, ACP agents and logging in, Windows notes' },
            { file: 'extending.md', label: 'Extending', blurb: 'Plugins: runners, guards, arbiters, listeners, log sinks, the registry' },
            { file: 'ai-playbook.md', label: 'Playbook for AI agents', blurb: 'For an agent that uses Indaba: the loop, exit codes, files, the board grammar' },
        ],
    },
    {
        group: 'Watch and debug runs',
        items: [
            { file: 'terminal.md', label: 'The terminal app', blurb: 'Home, starting runs, the dashboard, panes, reasoning and the board' },
            { file: 'web-view.md', label: 'Web view', blurb: 'indaba ui: runs, workflows and editing in a browser' },
            { file: 'workflow-assistant.md', label: 'Workflow assistant', blurb: 'Change a workflow by describing it: profiles, what is sent, proposals and accepting changes' },
            { file: 'work-graph.md', label: 'Work graph', blurb: 'Which features changed which files, drawn from git history' },
            { file: 'logging.md', label: 'Logging', blurb: 'Logs, Graylog, collectors, indaba report' },
        ],
    },
    {
        group: 'Patterns and engineering guides',
        items: [
            { file: 'agent-patterns.md', label: 'Agent patterns', blurb: 'How to arrange agents: in order, at once, in debate, self-healing, with a person; which work today and which are only specified' },
            { file: 'sdd-patterns.md', label: 'SDD a year on: patterns and a choice matrix', blurb: 'Four pattern families of spec-driven frameworks, what was measured, a matrix by kind of change, and how Indaba supports each' },
            { file: 'cost-experiments.md', label: 'Spending less: experiments', blurb: 'Ideas to try on your own setup: a model per role, shell steps, local models, a leaner debate; how to compare runs' },
            { file: 'code-driven-execution.md', label: 'Code-driven execution vs MCP', blurb: 'Let a script fetch and reduce the data instead of passing every result through the model: why it can cost less, how to set it up, when MCP is still better' },
        ],
    },
    {
        group: 'Project and contributing',
        items: [
            { file: 'whats-new.md', label: "What's new", blurb: 'What each release brought, newest first' },
            { file: 'upgrading.md', label: 'Upgrading and security', blurb: 'What to change for each release, and why the security fixes matter' },
            { file: 'roadmap.md', label: 'Roadmap', blurb: 'What is built in which order' },
            { file: 'vision.md', label: 'Vision', blurb: 'The founding requirement: mission and modules' },
            { file: 'hosted-service.md', label: 'Hosted service', blurb: 'What a hosted Indaba would need' },
            { file: 'development-workflow.md', label: 'Development workflow', blurb: 'Tracks, stages and gates' },
            { file: 'web-view-development.md', label: 'Web view development', blurb: 'Changing the page of indaba ui' },
        ],
    },
];

/** The four tiles of the landing page: the twelve pages a newcomer needs first. Each file must be in PAGES. */
export const TILES = [
    { title: 'Start here', files: ['positioning.md', 'getting-started.md', 'cookbook-tutorial.md'] },
    { title: 'Recipes', files: ['cookbook-review.md', 'cookbook-quick-start.md', 'playbook.md'] },
    { title: 'Reference', files: ['cli.md', 'workflow-format.md', 'web-view.md'] },
    { title: 'Releases and status', files: ['whats-new.md', 'using-the-alpha.md', 'roadmap.md'] },
];

/** Pages of docs/ that are deliberately not in the navigation, each with the reason. */
export const UNLISTED = {
    'README.md': 'the index of docs/ on GitHub; the site serves it as docs.html, with the grouped map of every page on top',
};

const listed = () => PAGES.flatMap((g) => g.items.map((i) => i.file));

/** Problems with the navigation: pages missing from it, entries without a file, duplicates. */
export function checkNavigation(docFiles) {
    const problems = [];
    const nav = listed();
    const seen = new Set();
    for (const file of nav) {
        if (seen.has(file)) problems.push(`${file} is listed twice in PAGES`);
        seen.add(file);
        if (!docFiles.includes(file)) problems.push(`PAGES names docs/${file}, which does not exist`);
        if (file in UNLISTED) problems.push(`${file} is both in PAGES and in UNLISTED`);
    }
    for (const tile of TILES) {
        for (const file of tile.files) {
            if (!nav.includes(file)) problems.push(`the landing tile "${tile.title}" names ${file}, which is not in PAGES`);
        }
    }
    for (const file of Object.keys(UNLISTED)) {
        if (!docFiles.includes(file)) problems.push(`UNLISTED names docs/${file}, which does not exist`);
    }
    for (const file of docFiles) {
        if (!seen.has(file) && !(file in UNLISTED)) {
            problems.push(
                `docs/${file} is not on the site: add it to PAGES in scripts/build-site.mjs (or to UNLISTED with the reason)`,
            );
        }
    }
    return problems;
}

/** The index for language models (llms.txt): the project in a few lines, then every page with its one-line purpose. */
export function llmsIndex(pages = PAGES) {
    const lines = [
        '# Indaba',
        '',
        '> Indaba is a deterministic orchestration, debate and observability engine for multi-agent AI workflows, in TypeScript for Node 22+, MIT licensed. A workflow is a graph of steps with quality gates; agents can debate to consensus; steps can leave each other notes on a run board; every run is traced with token and cost accounting.',
        '',
        'Start with the playbook for AI agents. The whole documentation as one file is llms-full.txt.',
        '',
        `- [llms-full.txt](${SITE_URL}llms-full.txt): every page below in one Markdown file`,
        '',
    ];
    for (const g of pages) {
        lines.push(`## ${g.group}`, '');
        for (const i of g.items) lines.push(`- [${i.label}](${SITE_URL}${htmlName(i.file)}): ${i.blurb}`);
        lines.push('');
    }
    lines.push('## Source', '', `- [Repository](${REPO}): code, specs and examples`, `- [Examples](${REPO}/tree/main/examples): workflow files that validate`, '');
    return lines.join('\n');
}

/** Every page of the navigation as one Markdown document, in navigation order, each under its title and address. */
export function llmsFull(read, pages = PAGES) {
    const parts = [llmsIndex(pages).trimEnd()];
    for (const g of pages) {
        for (const i of g.items) {
            parts.push(`---

Source: ${SITE_URL}${htmlName(i.file)}

${read(i.file).trimEnd()}`);
        }
    }
    return `${parts.join('\n\n')}\n`;
}

/** A heading's id, the way GitHub makes it, so `#logs` style links written for GitHub keep working. */
export function slug(text) {
    return text
        .trim()
        .toLowerCase()
        .replace(/<[^>]*>/g, '')
        .replace(/&[a-z]+;|&#\d+;/g, '')
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-');
}

/** Where a link written in docs/<from> points on the site. */
export function rewriteHref(href, pages) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//') || href.startsWith('#')) return href;
    const hashAt = href.indexOf('#');
    const target = hashAt === -1 ? href : href.slice(0, hashAt);
    const hash = hashAt === -1 ? '' : href.slice(hashAt);
    const resolved = path.posix.normalize(path.posix.join('docs', target));
    if (resolved.startsWith('docs/')) {
        const inside = resolved.slice('docs/'.length);
        if (inside.endsWith('.md') && pages.has(inside)) return `${htmlName(inside)}${hash}`;
        if (inside.startsWith('assets/')) return `${inside}${hash}`;
    }
    const kind = target.endsWith('/') || !path.posix.extname(resolved) ? 'tree' : 'blob';
    return `${REPO}/${kind}/main/${resolved.replace(/\/$/, '')}${hash}`;
}

export const htmlName = (file) => (file === 'README.md' ? 'docs.html' : file.replace(/\.md$/, '.html'));

/** Every page of the navigation, grouped, as the blocks of the landing page's map. */
export const fullMap = (pages = PAGES) =>
    `<div class="map-grid">${pages
        .map(
            (g) =>
                `<div><h3>${escapeHtml(g.group)}</h3><ul>${g.items
                    .map((i) => `<li><a href="${htmlName(i.file)}">${escapeHtml(i.label)}</a><span>${escapeHtml(i.blurb)}</span></li>`)
                    .join('')}</ul></div>`,
        )
        .join('')}</div>`;

const escapeHtml = (s) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function docFilesOf() {
    return fs
        .readdirSync(DOCS)
        .filter((f) => f.endsWith('.md'))
        .sort();
}

async function build() {
    const { Marked } = await import('marked');
    const template = fs.readFileSync(path.join(SITE, 'template.html'), 'utf8');
    const pages = new Set([...listed(), ...Object.keys(UNLISTED)]);
    const sha = (process.env.GITHUB_SHA ?? '').slice(0, 7);
    const built = /^[0-9a-f]{7}$/.test(sha) ? ` at <a href="${REPO}/commit/${sha}">${sha}</a>` : '';

    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'cli', 'package.json'), 'utf8')).version;
    const fill = (body, { title, description, current, file = 'index.html' }) => {
        let html = template
            .replace('@@BODY@@', () => body)
            .replace('@@TITLE@@', escapeHtml(title))
            .replace('@@DESCRIPTION@@', escapeHtml(description))
            .replace('@@BUILT@@', built)
            .replaceAll('@@URL@@', `${SITE_URL}${file === 'index.html' ? '' : file}`)
            .replaceAll('@@SITEURL@@', SITE_URL)
            .replaceAll('@@REPO@@', REPO);
        html = html.replace(/@@CUR:([a-z-]+)@@/g, (_, id) => (id === current ? ' aria-current="page"' : ''));
        return html;
    };

    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(path.join(OUT, 'site', 'fonts'), { recursive: true });
    fs.cpSync(path.join(DOCS, 'assets'), path.join(OUT, 'assets'), { recursive: true });
    for (const f of ['site.css', 'site.js']) fs.copyFileSync(path.join(SITE, f), path.join(OUT, 'site', f));
    const fontsource = path.join(ROOT, 'packages', 'web', 'node_modules', '@fontsource');
    const fonts = {
        'next-400.woff2': 'atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2',
        'next-700.woff2': 'atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff2',
        'next-800.woff2': 'atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-800-normal.woff2',
        'mono-400.woff2': 'atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-400-normal.woff2',
        'OFL.txt': 'atkinson-hyperlegible-next/LICENSE',
    };
    for (const [name, from] of Object.entries(fonts)) {
        fs.copyFileSync(path.join(fontsource, from), path.join(OUT, 'site', 'fonts', name));
    }
    fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
    fs.writeFileSync(path.join(OUT, 'llms.txt'), llmsIndex());
    fs.writeFileSync(path.join(OUT, 'llms-full.txt'), llmsFull((file) => fs.readFileSync(path.join(DOCS, file), 'utf8')));

    const sidenav = (current) =>
        PAGES.map(
            (g) =>
                `<h2>${escapeHtml(g.group)}</h2><ul>${g.items
                    .map(
                        (i) =>
                            `<li><a href="${htmlName(i.file)}"${i.file === current ? ' aria-current="page"' : ''}>${escapeHtml(i.label)}</a></li>`,
                    )
                    .join('')}</ul>`,
        ).join('');

    for (const file of pages) {
        const source = fs.readFileSync(path.join(DOCS, file), 'utf8');
        const headings = [];
        const used = new Map();
        const marked = new Marked({ gfm: true });
        marked.use({
            renderer: {
                heading({ tokens, depth }) {
                    const inner = this.parser.parseInline(tokens);
                    let id = slug(inner);
                    const n = used.get(id) ?? 0;
                    used.set(id, n + 1);
                    if (n > 0) id = `${id}-${n}`;
                    if (depth === 2 || depth === 3) headings.push({ depth, id, inner });
                    if (depth === 1) return `<h1 id="${id}">${inner}</h1>\n`;
                    return `<h${depth} id="${id}">${inner}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h${depth}>\n`;
                },
                link({ href, title, tokens }) {
                    const t = title ? ` title="${escapeHtml(title)}"` : '';
                    return `<a href="${escapeHtml(rewriteHref(href, pages))}"${t}>${this.parser.parseInline(tokens)}</a>`;
                },
                image({ href, title, text }) {
                    const t = title ? ` title="${escapeHtml(title)}"` : '';
                    return `<img src="${escapeHtml(rewriteHref(href, pages))}" alt="${escapeHtml(text)}"${t} loading="lazy">`;
                },
                table(token) {
                    return `<div class="table-wrap">${marked.Renderer.prototype.table.call(this, token)}</div>`;
                },
            },
        });
        let content = marked.parse(source);
        if (file === 'README.md') {
            content = content.replace('</p>', () => `</p>\n<section class="map map-inline" aria-label="All pages, grouped">${fullMap()}</section>`);
        }
        const h1 = /^#\s+(.+)$/m.exec(source);
        const heading = h1?.[1]?.replace(/`/g, '') ?? file;
        const firstPara = source
            .split(/\n\s*\n/)
            .find((p) => p.trim() && !p.startsWith('#') && !p.startsWith('|') && !p.startsWith('```'));
        const description = (firstPara ?? heading)
            .replace(/\s+/g, ' ')
            .replace(/[`*_]/g, '')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
            .slice(0, 180);
        const toc = headings.length
            ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ul>${headings
                  .map((h) => `<li class="l${h.depth}"><a href="#${h.id}">${h.inner.replace(/<[^>]*>/g, '')}</a></li>`)
                  .join('')}</ul></nav>`
            : '<div></div>';
        const body = `<div class="doc">
<nav class="sidenav" aria-label="Documentation">${sidenav(file)}</nav>
<main id="main" class="prose">${content}
<div class="pagefoot"><a href="${REPO}/edit/main/docs/${file}">Edit this page on GitHub</a><a href="${REPO}/blob/main/docs/${file}">View the Markdown</a></div>
</main>
${toc}
</div>`;
        const current = file.replace(/\.md$/, '');
        fs.writeFileSync(
            path.join(OUT, htmlName(file)),
            fill(body, { title: `${heading} · Indaba`, description, current, file: htmlName(file) }),
        );
    }

    const label = new Map(PAGES.flatMap((g) => g.items.map((i) => [i.file, i])));
    const docmap = `<div class="map-grid">${TILES.map(
        (t) =>
            `<div><h3>${escapeHtml(t.title)}</h3><ul>${t.files
                .map((f) => {
                    const i = label.get(f);
                    return `<li><a href="${htmlName(f)}">${escapeHtml(i.label)}</a><span>${escapeHtml(i.blurb)}</span></li>`;
                })
                .join('')}</ul></div>`,
    ).join('')}</div>
  <p class="map-all"><a class="btn" href="docs.html">Browse all docs</a> <span>${listed().length} pages, grouped by what you want to do.</span></p>`;
    const landing = fs
        .readFileSync(path.join(SITE, 'index.html'), 'utf8')
        .replace('@@HERO@@', () => fs.readFileSync(path.join(SITE, 'hero.svg'), 'utf8'))
        .replace('@@DOCMAP@@', () => docmap)
        .replaceAll('@@VERSION@@', version)
        .replaceAll('@@REPO@@', REPO);
    fs.writeFileSync(
        path.join(OUT, 'index.html'),
        fill(landing, {
            title: 'Indaba · let your agents argue, ship what they agree on',
            description:
                'A deterministic engine for multi-agent AI workflows: a graph of steps with quality gates, agents that debate to consensus, any runner, and traces with token and cost accounting.',
            current: 'index',
        }),
    );
    return pages.size + 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const problems = checkNavigation(docFilesOf());
    if (problems.length > 0) {
        for (const p of problems) console.error(`site: ${p}`);
        process.exit(1);
    }
    if (process.argv.includes('--check')) {
        console.log(`site: every page of docs/ is on the site (${listed().length} in the navigation)`);
    } else {
        const count = await build();
        console.log(`site: wrote ${count} pages to _site/`);
    }
}
