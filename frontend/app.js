
/*
 * CodeMind Frontend
 * FastAPI backend integration
 * Updated: safer event handling and error handling
 */
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const API = window.CODEMIND_API || (
    location.protocol.startsWith('http') && location.port === '8000'
        ? location.origin
        : 'http://127.0.0.1:8000'
);

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[char]));

let toastTimer;

const toast = message => {
    const element = $('#toast');
    if (!element) return;

    element.textContent = message;
    element.classList.add('show');

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        element.classList.remove('show');
    }, 2500);
};


/* =========================================
   PREVENT ACCIDENTAL FORM SUBMISSIONS
   ========================================= */

document.addEventListener('submit', event => {
    event.preventDefault();
}, true);


/* =========================================
   API HANDLER
   ========================================= */

async function api(path, body = {}, mock = null, method = 'POST') {
    try {
        const options = {
            method,
            headers: {
                'Content-Type': 'application/json'
            }
        };

        if (method !== 'GET' && method !== 'DELETE') {
            options.body = JSON.stringify(body);
        }

        const response = await fetch(API + path, options);

        if (!response.ok) {
            const error = await response.json().catch(() => ({}));

            throw new Error(
                error.detail || `API request failed: ${response.status}`
            );
        }

        return await response.json();

    } catch (error) {
        console.error('CodeMind API Error:', error);

        if (error instanceof TypeError) {
            throw new Error(
                'Cannot reach the CodeMind backend at ' + API +
                '. Is it running?'
            );
        }

        throw error;
    }
}


/* =========================================
   THEMES AND APPEARANCE
   ========================================= */

const THEMES = {
    light: ['#f5f6f8', '#181c24'],
    dark: ['#0d1117', '#e6e9ef'],
    nord: ['#2e3440', '#eceff4'],
    dracula: ['#21222c', '#f8f8f2'],
    solarized: ['#fdf6e3', '#073642'],
    midnight: ['#000000', '#f2f2f7'],
    forest: ['#0f1a14', '#e4f0e8']
};

const LIGHT = new Set(['light', 'solarized']);

const ACCENTS = {
    indigo: '#6366f1',
    blue: '#2f81f7',
    teal: '#14b8a6',
    green: '#22c55e',
    amber: '#f5a524',
    rose: '#f43f5e',
    violet: '#a855f7',
    orange: '#fb7a2b'
};


// Safely load preferences from localStorage.
function loadPreferences() {
    const defaults = {
        theme: 'dark',
        accent: 'indigo'
    };

    try {
        const saved = JSON.parse(
            localStorage.getItem('codemind-prefs') || '{}'
        );

        return {
            theme: THEMES[saved.theme] || saved.theme === 'system'
                ? saved.theme
                : defaults.theme,

            accent: ACCENTS[saved.accent]
                ? saved.accent
                : defaults.accent
        };

    } catch (error) {
        console.warn('Invalid saved preferences:', error);
        return defaults;
    }
}

let prefs = loadPreferences();

const media = window.matchMedia('(prefers-color-scheme: dark)');

const resolved = () => {
    return prefs.theme === 'system'
        ? (media.matches ? 'dark' : 'light')
        : prefs.theme;
};


function applyPrefs() {
    document.documentElement.dataset.theme = resolved();
    document.documentElement.dataset.accent = prefs.accent;

    try {
        localStorage.setItem(
            'codemind-prefs',
            JSON.stringify(prefs)
        );
    } catch (error) {
        console.warn('Could not save preferences:', error);
    }

    renderSettings();
}


media.addEventListener('change', () => {
    if (prefs.theme === 'system') {
        applyPrefs();
    }
});


$('#modeBtn')?.addEventListener('click', event => {
    event.preventDefault();

    prefs.theme = LIGHT.has(resolved())
        ? 'dark'
        : 'light';

    applyPrefs();
});


function swatches(element) {
    if (!element) return;

    element.innerHTML = Object.entries(ACCENTS)
        .map(([key, color]) => `
            <button
                type="button"
                class="sw ${key === prefs.accent ? 'sel' : ''}"
                data-a="${key}"
                title="${key}"
                aria-label="${key}"
                style="background:${color}">
            </button>
        `).join('');

    element.querySelectorAll('.sw').forEach(button => {
        button.addEventListener('click', event => {
            event.preventDefault();

            prefs.accent = button.dataset.a;
            applyPrefs();
        });
    });
}


function renderSettings() {
    swatches($('#quickAccents'));
    swatches($('#accentGrid'));

    const modeChips = $('#modeChips');

    if (!modeChips) return;

    modeChips.innerHTML = ['light', 'dark', 'system']
        .map(mode => {
            const selected = mode === 'system'
                ? prefs.theme === 'system'
                : resolved() === mode && prefs.theme !== 'system';

            return `
                <button
                    type="button"
                    class="chip ${selected ? 'sel' : ''}"
                    data-m="${mode}">
                    ${mode}
                </button>
            `;
        }).join('');

    $$('#modeChips .chip').forEach(button => {
        button.addEventListener('click', event => {
            event.preventDefault();

            prefs.theme = button.dataset.m;
            applyPrefs();
        });
    });

    const themeGrid = $('#themeGrid');

    if (!themeGrid) return;

    themeGrid.innerHTML = Object.entries(THEMES)
        .map(([key, [background, text]]) => `
            <button
                type="button"
                class="theme-card ${key === prefs.theme ? 'sel' : ''}"
                data-t="${key}"
                style="--p-bg:${background};--p-tx:${text}">

                <b>${key}</b>

                <div class="dots">
                    <i style="background:${ACCENTS[prefs.accent]}"></i>
                    <i style="background:${text}"></i>
                </div>

            </button>
        `).join('');

    $$('.theme-card').forEach(button => {
        button.addEventListener('click', event => {
            event.preventDefault();

            prefs.theme = button.dataset.t;
            applyPrefs();
        });
    });
}


/* =========================================
   NAVIGATION
   ========================================= */

const titles = {
    repos: 'Repositories',
    explain: 'Explain code',
    debug: 'Debug',
    impact: 'Impact analysis',
    tests: 'Generate tests',
    settings: 'Appearance'
};


function show(view) {
    $$('.view').forEach(element => {
        element.classList.toggle(
            'active',
            element.id === 'view-' + view
        );
    });

    $$('.nav').forEach(button => {
        button.classList.toggle(
            'active',
            button.dataset.view === view
        );
    });

    if ($('#viewTitle')) {
        $('#viewTitle').textContent = titles[view] || view;
    }

    $('#sidebar')?.classList.remove('open');
}


$$('.nav').forEach(button => {
    button.addEventListener('click', event => {
        event.preventDefault();
        show(button.dataset.view);
    });
});


$('#menuBtn')?.addEventListener('click', event => {
    event.preventDefault();
    $('#sidebar')?.classList.toggle('open');
});


const busy = async (button, callback) => {
    if (!button || button.disabled) return;

    button.disabled = true;

    try {
        await callback();
    } catch (error) {
        console.error(error);
        toast(error.message || 'Something went wrong.');
    } finally {
        button.disabled = false;
    }
};


/* =========================================
   REPOSITORIES
   ========================================= */

const repos = [];

let activeRepo = null;
let activeRepoId = null;


function selectNone() {
    activeRepo = null;
    activeRepoId = null;

    if ($('#activeRepo')) $('#activeRepo').textContent = 'none selected';

    drawGraph([], []);
}


function renderRepos() {
    const container = $('#repoList');

    if (!container) return;

    container.innerHTML = repos.length
        ? repos.map((repo, index) => `
            <div class="repo-wrap">
                <button
                    type="button"
                    class="repo ${repo.repo_id === activeRepoId ? 'sel' : ''}"
                    data-i="${index}">

                    <b>${esc(repo.name)}</b>

                    <small>
                        ${repo.files} files ·
                        ${repo.symbols} symbols ·
                        ${repo.edges} edges
                    </small>
                </button>

                <button
                    type="button"
                    class="repo-del"
                    data-d="${index}"
                    title="Delete repository"
                    aria-label="Delete ${esc(repo.name)}">✕</button>
            </div>
        `).join('')

        : `
            <p class="empty">
                No repositories yet.
                Paste a GitHub URL above to index one.
            </p>
        `;

    $$('.repo').forEach(button => {
        button.addEventListener('click', event => {
            event.preventDefault();

            const repo = repos[Number(button.dataset.i)];

            if (!repo) return;

            activeRepo = repo.name;
            activeRepoId = repo.repo_id;

            $('#activeRepo').textContent = activeRepo;

            renderRepos();
            loadRepositoryGraph();

            toast('Repository selected');
        });
    });

    $$('.repo-del').forEach(button => {
        button.addEventListener('click', async event => {
            event.preventDefault();
            event.stopPropagation();

            const index = Number(button.dataset.d);
            const repo = repos[index];

            if (!repo) return;

            if (!confirm(`Delete "${repo.name}"?\n\nThis removes the cloned files and its saved analysis from this computer.`)) {
                return;
            }

            button.disabled = true;

            try {
                await api(
                    `/repos/${encodeURIComponent(repo.repo_id)}`,
                    {},
                    null,
                    'DELETE'
                );

                repos.splice(index, 1);

                if (repo.repo_id === activeRepoId) {
                    const next = repos[repos.length - 1];

                    if (next) {
                        activeRepo = next.name;
                        activeRepoId = next.repo_id;
                        $('#activeRepo').textContent = activeRepo;
                        loadRepositoryGraph();
                    } else {
                        selectNone();
                    }
                }

                renderRepos();
                toast('Repository deleted');

            } catch (error) {
                button.disabled = false;
                toast(error.message || 'Could not delete repository');
            }
        });
    });
}


/* =========================================
   INDEX REPOSITORY
   ========================================= */

$('#indexBtn')?.addEventListener('click', event => {
    event.preventDefault();

    // Use currentTarget, not target.
    const button = event.currentTarget;

    busy(button, async () => {
        const url = $('#repoUrl')?.value.trim();

        if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(url)) {
            toast('Enter a valid GitHub repository URL');
            return;
        }

        const progress = $('#progress');
        const fill = $('#barFill');
        const progressText = $('#progText');

        progress?.classList.remove('hidden');

        if (fill) fill.style.width = '10%';
        if (progressText) progressText.textContent = 'Connecting to GitHub...';

        try {
            if (fill) fill.style.width = '30%';
            if (progressText) progressText.textContent = 'Cloning repository...';

            const result = await api('/repos', { url });

            if (!result.repo_id) {
                throw new Error('Backend did not return a repository ID.');
            }

            if (fill) fill.style.width = '75%';
            if (progressText) progressText.textContent = 'Loading repository graph...';

            // Avoid adding duplicate entries.
            const existingIndex = repos.findIndex(
                repo => repo.repo_id === result.repo_id
            );

            if (existingIndex >= 0) {
                repos[existingIndex] = result;
            } else {
                repos.push(result);
            }

            activeRepo = result.name;
            activeRepoId = result.repo_id;

            if ($('#activeRepo')) {
                $('#activeRepo').textContent = activeRepo;
            }

            renderRepos();

            if (fill) fill.style.width = '100%';

            await loadRepositoryGraph();

            $('#repoUrl').value = '';

            toast('Repository indexed successfully');

        } finally {
            // Always hide progress, even if indexing fails.
            progress?.classList.add('hidden');

            if (fill) fill.style.width = '0%';
        }
    });
});


/* =========================================
   REPOSITORY GRAPH
   ========================================= */

function drawGraph(nodes, edges, total) {
    const container = $('#graph');

    if (!container) return;

    if (!nodes || !nodes.length) {
        container.innerHTML = `
            <div class="graph-placeholder">
                <div class="graph-placeholder-icon">◎</div>
                <p>No graph data available. Only Python files are analysed.</p>
            </div>
        `;
        return;
    }

    // Keep the picture readable: cap each column.
    const CAP = { file: 25, group: 40, method: 40 };
    const column = node =>
        node.type === 'file' ? 'file'
        : node.type === 'method' ? 'method'
        : 'group'; // classes and functions share the middle column

    const xs = { file: 30, group: 390, method: 750 };
    const buckets = { file: [], group: [], method: [] };

    nodes.forEach(node => {
        const name = column(node);
        if (buckets[name].length < CAP[name]) buckets[name].push(node);
    });

    const nodeWidth = 220, nodeHeight = 46, gap = 64;
    const positions = {};
    let rows = 1;

    Object.entries(buckets).forEach(([name, items]) => {
        rows = Math.max(rows, items.length);
        items.forEach((node, i) => {
            positions[node.id] = { x: xs[name], y: 20 + i * gap };
        });
    });

    const shown = Object.keys(positions).length;
    const width = 1000;
    const height = rows * gap + 50;

    const edgeMarkup = (edges || [])
        .filter(e => positions[e.source] && positions[e.target])
        .map(e => {
            const a = positions[e.source], b = positions[e.target];
            const forward = a.x <= b.x;
            const x1 = forward ? a.x + nodeWidth : a.x;
            const x2 = forward ? b.x : b.x + nodeWidth;
            const y1 = a.y + nodeHeight / 2, y2 = b.y + nodeHeight / 2;
            const bend = forward ? 60 : -60;

            return `<path class="edge" d="M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}"
                fill="none" opacity="${e.type === 'contains' ? 0.25 : 0.8}">
                <title>${esc(e.type)}</title></path>`;
        }).join('');

    const clip = text => text.length > 28 ? text.slice(0, 27) + '…' : text;

    const nodeMarkup = Object.values(buckets).flat().map(node => {
        const p = positions[node.id];
        const sub = node.type === 'method' && node.class
            ? `method · ${node.class}` : node.type;

        return `<g class="node"><title>${esc(node.file)}:${node.line}</title>
            <rect x="${p.x}" y="${p.y}" width="${nodeWidth}" height="${nodeHeight}" rx="9"></rect>
            <text x="${p.x + 12}" y="${p.y + 20}" style="text-anchor:start">${esc(clip(node.label))}</text>
            <text x="${p.x + 12}" y="${p.y + 36}" style="text-anchor:start;font-size:9px" opacity="0.65">${esc(clip(sub))}</text>
        </g>`;
    }).join('');

    const all = total || nodes.length;
    const note = shown < all
        ? `<p class="empty" style="margin-top:8px">Showing ${shown} of ${all} nodes.</p>`
        : '';

    container.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" width="100%" role="img"
             aria-label="Code relationship graph">${edgeMarkup}${nodeMarkup}</svg>${note}`;
}


/* =========================================
   LOAD REPOSITORY GRAPH
   ========================================= */

async function loadRepositoryGraph() {
    if (!activeRepoId) return;

    try {
        const result = await api(
            `/repos/${encodeURIComponent(activeRepoId)}/graph`,
            {},
            null,
            'GET'
        );

        drawGraph(
            result.nodes || [],
            result.edges || [],
            result.total_nodes
        );

    } catch (error) {
        console.error('Graph loading error:', error);

        drawGraph([], []);

        toast('Could not load repository graph');
    }
}


/* =========================================
   CHAT MESSAGES
   ========================================= */

function addMsg(type, html) {
    const message = document.createElement('div');

    message.className = 'msg ' + type;
    message.innerHTML = html;

    const container = $('#msgs');

    if (!container) return null;

    container.querySelector('.empty')?.remove();
    container.querySelector('.welcome-message')?.remove();

    container.append(message);
    container.scrollTop = container.scrollHeight;

    return message;
}


/* =========================================
   EXPLAIN CODE
   ========================================= */

function formatAnswer(text) {
    // Escape first, then add minimal markdown: ``` blocks, `code`, **bold**, newlines.
    return String(text ?? '')
        .split(/```[\w+-]*\n?/)
        .map((part, i) => i % 2
            ? `<pre>${esc(part.trimEnd())}</pre>`
            : esc(part)
                .replace(/`([^`\n]+)`/g, '<code>$1</code>')
                .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
                .replace(/\n/g, '<br>'))
        .join('');
}


async function streamExplain(body, onEvent) {
    let response;

    try {
        response = await fetch(API + '/explain/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
    } catch (error) {
        throw new Error('Cannot reach the CodeMind backend at ' + API + '. Is it running?');
    }

    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail || `API request failed: ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { value, done } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        let newline;

        while ((newline = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);

            if (line) onEvent(JSON.parse(line));
        }
    }

    if (buffer.trim()) onEvent(JSON.parse(buffer));
}


async function ask() {
    const question = $('#q')?.value.trim();

    if (!question) return;

    if (!activeRepoId) {
        toast('Index or select a repository first');
        return;
    }

    addMsg('user', esc(question));

    $('#q').value = '';

    const button = $('#askBtn');

    if (button) button.disabled = true;

    const bubble = addMsg('bot', '<span class="empty">Reading the code and loading the model…</span>');
    const scroll = () => { const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; };

    let text = '';

    try {
        await streamExplain(
            { repo_id: activeRepoId, query: question },
            data => {
                if (data.type === 'token') {
                    text += data.text;
                    bubble.innerHTML = formatAnswer(text);
                    scroll();

                } else if (data.type === 'error') {
                    throw new Error(data.detail);

                } else if (data.type === 'done') {
                    const citations = (data.citations || [])
                        .map(c => `<span class="cite">${esc(c.id)} · ${esc(c.file)}:${c.start_line}-${c.end_line}</span>`)
                        .join('');

                    const note = data.cited_by_model === false
                        ? '<br><small class="empty">The model did not cite sources; these are the files it was given.</small>'
                        : '';

                    bubble.innerHTML = formatAnswer(data.answer) + '<br>' + citations + note;
                    scroll();

                    drawGraph(data.nodes || [], data.edges || []);
                }
            }
        );

    } catch (error) {
        console.error(error);

        const message = esc(error.message || 'Unable to get an explanation.');

        bubble.innerHTML = text
            ? formatAnswer(text) + `<br><small class="empty">${message}</small>`
            : message;

        toast(error.message || 'Explanation failed');

    } finally {
        if (button) button.disabled = false;
    }
}


$('#askBtn')?.addEventListener('click', event => {
    event.preventDefault();
    ask();
});


$('#q')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        ask();
    }
});


/* =========================================
   DEBUG
   ========================================= */

const diffCol = lines => `<pre>${lines.map(line =>
    `<span class="l ${line.c || ''}">${esc(line.t) || ' '}</span>`
).join('')}</pre>`;


$('#dbgBtn')?.addEventListener('click', event => {
    event.preventDefault();

    busy(event.currentTarget, async () => {
        const code = $('#dbgCode').value;
        const error = $('#dbgErr').value;

        if (!code.trim() || !error.trim()) {
            toast('Enter both code and error message');
            return;
        }

        $('#dbgOut').innerHTML = '<p class="empty">Analysing… a local model can take a minute.</p>';

        let result;

        try {
            result = await api('/debug', { code, error });
        } catch (err) {
            $('#dbgOut').innerHTML = '';
            throw err;
        }

        const original = result.original.map(line => ({
            t: line,
            c: result.patched.includes(line) ? '' : 'del'
        }));

        const patched = result.patched.map(line => ({
            t: line,
            c: result.original.includes(line) ? '' : 'add'
        }));

        const check = result.syntax_ok === true ? 'Syntax check: passed'
            : result.syntax_ok === false ? 'Syntax check: failed'
            : 'Syntax check: n/a (not Python)';

        $('#dbgOut').innerHTML = `
            <h2>Root cause</h2>
            <p>${formatAnswer(result.root_cause)}</p>
            <div>
                <span class="pill ${result.syntax_ok ? 'ok' : ''}">${check}</span>
                <span class="pill">AI suggestion, not executed. Review before using.</span>
            </div>
            <div class="diff">
                <div><small class="empty">Original</small>${diffCol(original)}</div>
                <div><small class="empty">Suggested patch</small>${diffCol(patched)}</div>
            </div>
        `;
    });
});


/* =========================================
   IMPACT ANALYSIS
   ========================================= */

$('#impactBtn')?.addEventListener('click', event => {
    event.preventDefault();

    busy(event.currentTarget, async () => {
        if (!activeRepoId) {
            toast('Index or select a repository first');
            return;
        }

        const functionName = $('#fnName').value.trim();

        if (!functionName) {
            toast('Enter a function name');
            return;
        }

        const result = await api('/impact', {
            repo_id: activeRepoId,
            symbol: functionName
        });

        const shownCount = (result.affected || []).length;

        const row = item => `
            <div class="imp" title="${esc(item.file)}:${item.line}">
                <span>${esc(item.n)}</span>
                <div class="bar"><i style="width:${Math.max(10, 100 - item.d * 22)}%"></i></div>
                <span>Distance ${item.d}</span>
            </div>`;

        const where = item => `
            <div class="imp" title="${esc(item.file)}:${item.line}">
                <span>${esc(item.n)}</span>
                <span></span>
                <span>${esc(item.file)}:${item.line}</span>
            </div>`;

        const chips = list => list.map(t => `<span class="cite">${esc(t)}</span>`).join('');

        const defs = (result.defined_in || []);

        $('#impactOut').innerHTML = `
            <h2>Blast radius for ${esc(functionName)}</h2>
            <p>${esc(result.summary)}</p>

            ${defs.length ? `<p class="empty">Defined in: ${defs.map(esc).join(' · ')}${
                defs.length > 1 ? ' (several definitions share this name; results are combined)' : ''}</p>` : ''}

            ${(result.affected || []).map(row).join('')}

            ${result.total_affected > shownCount
                ? `<p class="empty">Showing ${shownCount} of ${result.total_affected}.</p>` : ''}

            ${(result.possible_callers || []).length ? `
                <h2>Possible callers (matched by name only)</h2>
                <p class="empty">These calls use the same name but the analysis could not
                tie them to one definition, so they are not confirmed.</p>
                ${result.possible_callers.map(where).join('')}
                ${result.total_possible > result.possible_callers.length
                    ? `<p class="empty">Showing ${result.possible_callers.length} of ${result.total_possible}.</p>` : ''}
            ` : ''}

            ${(result.depends_on || []).length ? `
                <h2>${esc(functionName)} depends on</h2>
                ${result.depends_on.map(row).join('')}
            ` : ''}

            <h2>Tests to re-run</h2>
            ${(result.tests || []).length ? chips(result.tests) : ''}
            ${(result.tests_by_name || []).length
                ? `<p class="empty">Mention the name only:</p>${chips(result.tests_by_name)}` : ''}
            ${!(result.tests || []).length && !(result.tests_by_name || []).length
                ? '<p class="empty">No tests in this repository reach this function.</p>' : ''}
        `;
    });
});


/* =========================================
   TEST GENERATION
   ========================================= */

$('#testBtn')?.addEventListener('click', event => {
    event.preventDefault();

    busy(event.currentTarget, async () => {
        if (!activeRepoId) {
            toast('Index or select a repository first');
            return;
        }

        const functionName = $('#testFn').value.trim();

        if (!functionName) {
            toast('Enter a function name');
            return;
        }

        $('#testOut').innerHTML = '<p class="empty">Generating… a local model can take a minute.</p>';

        let result;

        try {
            result = await api('/tests', {
                repo_id: activeRepoId,
                symbol: functionName
            });
        } catch (err) {
            $('#testOut').innerHTML = '';
            throw err;
        }

        $('#testOut').innerHTML = `
            <h2>Generated tests for ${esc(result.symbol)}</h2>
            <pre>${esc(result.code)}</pre>
            <div>
                <span class="pill">${esc(result.file)}:${result.line}</span>
                <span class="pill">AI-generated, not executed. Run with pytest and review.</span>
            </div>
        `;
    });
});


/* =========================================
   INITIALIZATION
   ========================================= */

async function loadSavedRepositories() {
    try {
        const result = await api('/repos', {}, null, 'GET');

        repos.push(...(result.repos || []));

        if (repos.length) {
            const last = repos[repos.length - 1];

            activeRepo = last.name;
            activeRepoId = last.repo_id;

            if ($('#activeRepo')) $('#activeRepo').textContent = activeRepo;

            loadRepositoryGraph();
        }

        renderRepos();

    } catch (error) {
        // Backend not running yet; a clear error appears on the first action.
        console.warn('Could not load saved repositories:', error.message);
    }
}

applyPrefs();
renderRepos();
loadSavedRepositories();
