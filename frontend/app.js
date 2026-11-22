
/*
 * CodeMind Frontend
 *
 * To connect your FastAPI backend, configure:
 * window.CODEMIND_API = "http://localhost:8000/api";
 *
 * If no API is configured, demo responses are used.
 */

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const API = window.CODEMIND_API || null;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const esc = value => String(value).replace(/[&<>"]/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
}[char]));

let toastTimer;

const toast = message => {
    const element = $('#toast');

    element.textContent = message;
    element.classList.add('show');

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        element.classList.remove('show');
    }, 2500);
};


/* =========================================
   API HANDLER
   ========================================= */

async function api(path, body, mock) {

    if (API) {
        try {
            const response = await fetch(API + path, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(body)
            });

            if (response.ok) {
                return await response.json();
            }

            toast('Backend request failed. Using demo data.');

        } catch (error) {
            toast('Backend unreachable. Using demo data.');
        }
    }

    await wait(700);

    return mock(body);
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

let prefs = {
    theme: 'dark',
    accent: 'indigo',
    ...JSON.parse(localStorage.getItem('codemind-prefs') || '{}')
};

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


$('#modeBtn').onclick = () => {

    prefs.theme = LIGHT.has(resolved())
        ? 'dark'
        : 'light';

    applyPrefs();
};


function swatches(element) {

    if (!element) return;

    element.innerHTML = Object.entries(ACCENTS)
        .map(([key, color]) => `
            <button
                class="sw ${key === prefs.accent ? 'sel' : ''}"
                data-a="${key}"
                title="${key}"
                aria-label="${key}"
                style="background:${color}">
            </button>
        `).join('');

    element.querySelectorAll('.sw').forEach(button => {

        button.onclick = () => {
            prefs.accent = button.dataset.a;
            applyPrefs();
        };

    });
}


function renderSettings() {

    swatches($('#quickAccents'));
    swatches($('#accentGrid'));

    const modeChips = $('#modeChips');

    modeChips.innerHTML = ['light', 'dark', 'system']
        .map(mode => {

            const selected = mode === 'system'
                ? prefs.theme === 'system'
                : resolved() === mode && prefs.theme !== 'system';

            return `
                <button
                    class="chip ${selected ? 'sel' : ''}"
                    data-m="${mode}">
                    ${mode}
                </button>
            `;

        }).join('');


    $$('#modeChips .chip').forEach(button => {

        button.onclick = () => {
            prefs.theme = button.dataset.m;
            applyPrefs();
        };

    });


    const themeGrid = $('#themeGrid');

    themeGrid.innerHTML = Object.entries(THEMES)
        .map(([key, [background, text]]) => {

            return `
                <button
                    class="theme-card ${key === prefs.theme ? 'sel' : ''}"
                    data-t="${key}"
                    style="--p-bg:${background};--p-tx:${text}">

                    <b>${key}</b>

                    <div class="dots">
                        <i style="background:${ACCENTS[prefs.accent]}"></i>
                        <i style="background:${text}"></i>
                    </div>

                </button>
            `;

        }).join('');


    $$('.theme-card').forEach(button => {

        button.onclick = () => {
            prefs.theme = button.dataset.t;
            applyPrefs();
        };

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


    $('#viewTitle').textContent = titles[view];

    $('#sidebar').classList.remove('open');

}


$$('.nav').forEach(button => {

    button.onclick = () => {
        show(button.dataset.view);
    };

});


$('#menuBtn').onclick = () => {
    $('#sidebar').classList.toggle('open');
};


const busy = async (button, callback) => {

    button.disabled = true;

    try {
        await callback();
    } catch (error) {
        console.error(error);
        toast('Something went wrong. Please try again.');
    } finally {
        button.disabled = false;
    }

};


/* =========================================
   REPOSITORIES
   ========================================= */

const repos = [];

let activeRepo = null;


function renderRepos() {

    $('#repoList').innerHTML = repos.length

        ? repos.map((repo, index) => {

            return `
                <button
                    class="repo ${repo.name === activeRepo ? 'sel' : ''}"
                    data-i="${index}">

                    <b>${esc(repo.name)}</b>

                    <small>
                        ${repo.files} files ·
                        ${repo.symbols} symbols ·
                        ${repo.edges} edges
                    </small>

                </button>
            `;

        }).join('')

        : `
            <p class="empty">
                No repositories yet.
                Paste a GitHub URL above to index one.
            </p>
        `;


    $$('.repo').forEach(button => {

        button.onclick = () => {

            const repo = repos[Number(button.dataset.i)];

            activeRepo = repo.name;

            $('#activeRepo').textContent = activeRepo;

            renderRepos();

            toast('Repository selected');

        };

    });

}


$('#indexBtn').onclick = event => busy(event.target, async () => {

    const url = $('#repoUrl').value.trim();

    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+/.test(url)) {
        return toast('Enter a valid GitHub repository URL');
    }

    const steps = [
        'Cloning repository',
        'Parsing syntax trees',
        'Building call graph',
        'Embedding code chunks'
    ];

    const progress = $('#progress');
    const fill = $('#barFill');

    progress.classList.remove('hidden');

    fill.style.width = '0%';


    for (let index = 0; index < steps.length; index++) {

        $('#progText').textContent = steps[index] + '…';

        fill.style.width = ((index + 1) * 25) + '%';

        await wait(700);

    }


    const result = await api('/repos', { url }, () => ({

        name: url
            .split('github.com/')[1]
            .replace(/\.git$/, ''),

        files: 128,
        symbols: 942,
        edges: 2310

    }));


    repos.push(result);

    activeRepo = result.name;

    $('#activeRepo').textContent = activeRepo;

    progress.classList.add('hidden');

    fill.style.width = '0%';

    $('#repoUrl').value = '';

    renderRepos();

    toast('Repository indexed successfully');

});


/* =========================================
   EXPLAIN CODE
   ========================================= */

function drawGraph(nodes, edges) {

    if (!nodes || !nodes.length) {
        $('#graph').innerHTML = `
            <div class="graph-placeholder">
                <div class="graph-placeholder-icon">◎</div>
                <p>No call flow available.</p>
            </div>
        `;
        return;
    }

    const width = 300;
    const nodeHeight = 46;
    const gap = 34;
    const height = nodes.length * (nodeHeight + gap);

    const positions = {};

    nodes.forEach((node, index) => {

        positions[node] = {
            x: 150,
            y: 10 + index * (nodeHeight + gap)
        };

    });


    const edgeMarkup = (edges || [])
        .filter(([from, to]) => positions[from] && positions[to])
        .map(([from, to]) => {

            return `
                <path
                    class="edge"
                    d="M150 ${positions[from].y + nodeHeight}
                       L150 ${positions[to].y}"
                    marker-end="url(#arr)">
                </path>
            `;

        }).join('');


    const nodeMarkup = nodes.map(node => {

        return `
            <g class="node">
                <rect
                    x="25"
                    y="${positions[node].y}"
                    width="250"
                    height="${nodeHeight}"
                    rx="8">
                </rect>

                <text
                    x="150"
                    y="${positions[node].y + nodeHeight / 2 + 4}">
                    ${esc(node)}
                </text>
            </g>
        `;

    }).join('');


    $('#graph').innerHTML = `

        <svg viewBox="0 0 ${width} ${height}">

            <defs>
                <marker
                    id="arr"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto">

                    <path
                        d="M0 0L10 5L0 10z"
                        fill="var(--accent-2)">
                    </path>

                </marker>
            </defs>

            ${edgeMarkup}
            ${nodeMarkup}

        </svg>

    `;

}


function addMsg(type, html) {

    const message = document.createElement('div');

    message.className = 'msg ' + type;

    message.innerHTML = html;

    const container = $('#msgs');

    container.querySelector('.empty')?.remove();
    container.querySelector('.welcome-message')?.remove();

    container.append(message);

    container.scrollTop = container.scrollHeight;

}


async function ask() {

    const question = $('#q').value.trim();

    if (!question) return;

    if (!activeRepo) {
        return toast('Index or select a repository first');
    }


    addMsg('user', esc(question));

    $('#q').value = '';

    const button = $('#askBtn');

    button.disabled = true;

    try {

        const result = await api('/explain', {

            repo: activeRepo,
            query: question

        }, () => ({

            answer:
                'Authentication starts at the /login route. ' +
                'The handler calls authenticate(), which loads the user ' +
                'and runs validate_user() to check the password hash. ' +
                'On success create_token() issues a signed JWT.',

            citations: [
                'app/routes/auth.py:21',
                'app/services/auth.py:44',
                'app/utils/security.py:12',
                'app/services/token.py:30'
            ],

            nodes: [
                'POST /login',
                'authenticate()',
                'validate_user()',
                'verify_hash()',
                'create_token()'
            ],

            edges: [
                ['POST /login', 'authenticate()'],
                ['authenticate()', 'validate_user()'],
                ['validate_user()', 'verify_hash()'],
                ['authenticate()', 'create_token()']
            ]

        }));


        const citations = (result.citations || [])
            .map(citation => {
                return `<span class="cite">${esc(citation)}</span>`;
            }).join('');


        addMsg(
            'bot',
            esc(result.answer) + '<br>' + citations
        );


        drawGraph(
            result.nodes || [],
            result.edges || []
        );

    } finally {

        button.disabled = false;

    }

}


$('#askBtn').onclick = ask;

$('#q').onkeydown = event => {

    if (event.key === 'Enter') {
        ask();
    }

};


/* =========================================
   DEBUG
   ========================================= */

const diffCol = lines => {

    return `
        <pre>
            ${lines.map(line => `
                <span class="l ${line.c || ''}">
                    ${esc(line.t) || ' '}
                </span>
            `).join('')}
        </pre>
    `;

};


$('#dbgBtn').onclick = event => busy(event.target, async () => {

    const code = $('#dbgCode').value;

    const error = $('#dbgErr').value;

    if (!code.trim() || !error.trim()) {
        return toast('Enter both code and error message');
    }


    const result = await api('/debug', {

        code,
        error

    }, () => ({

        root_cause:
            'get_user() returns None when no user matches, ' +
            'but greet() indexes the result without checking.',

        confidence: 0.91,

        tests: {
            passed: 12,
            failed: 0
        },

        original: code.split('\n'),

        patched: code.replace(
            '    return "Hello " + user["name"]',

            '    if user is None:\n' +
            '        return "Hello guest"\n' +
            '    return "Hello " + user["name"]'

        ).split('\n')

    }));


    const original = result.original.map(line => ({

        t: line,
        c: result.patched.includes(line) ? '' : 'del'

    }));


    const patched = result.patched.map(line => ({

        t: line,
        c: result.original.includes(line) ? '' : 'add'

    }));


    $('#dbgOut').innerHTML = `

        <h2>Root cause</h2>

        <p>${esc(result.root_cause)}</p>

        <div>
            <span class="pill">
                Confidence ${(result.confidence * 100) | 0}%
            </span>

            <span class="pill ok">
                Sandbox: ${result.tests.passed} passed,
                ${result.tests.failed} failed
            </span>
        </div>

        <div class="diff">

            <div>
                <small class="empty">Original</small>
                ${diffCol(original)}
            </div>

            <div>
                <small class="empty">Suggested patch</small>
                ${diffCol(patched)}
            </div>

        </div>

    `;

});


/* =========================================
   IMPACT ANALYSIS
   ========================================= */

$('#impactBtn').onclick = event => busy(event.target, async () => {

    if (!activeRepo) {
        return toast('Index or select a repository first');
    }

    const functionName = $('#fnName').value.trim();

    if (!functionName) {
        return toast('Enter a function name');
    }


    const result = await api('/impact', {

        repo: activeRepo,
        symbol: functionName

    }, () => ({

        affected: [

            { n: 'authenticate()', d: 1 },
            { n: 'POST /login', d: 2 },
            { n: 'refresh_session()', d: 2 },
            { n: 'GET /profile', d: 3 },
            { n: 'admin_panel()', d: 3 }

        ],

        tests: [

            'tests/test_auth.py::test_login_ok',
            'tests/test_auth.py::test_bad_password',
            'tests/test_session.py::test_refresh'

        ],

        summary:
            'Medium risk: the change reaches 2 public endpoints ' +
            'through 5 functions.'

    }));


    $('#impactOut').innerHTML = `

        <h2>Blast radius for ${esc(functionName)}()</h2>

        <p>${esc(result.summary)}</p>

        ${(result.affected || []).map(item => `

            <div class="imp">

                <span>${esc(item.n)}</span>

                <div class="bar">
                    <i style="width:${100 - item.d * 22}%"></i>
                </div>

                <span>Distance ${item.d}</span>

            </div>

        `).join('')}

        <h2>Tests to re-run</h2>

        ${(result.tests || []).map(test => `
            <span class="cite">${esc(test)}</span>
        `).join('')}

    `;

});


/* =========================================
   TEST GENERATION
   ========================================= */

$('#testBtn').onclick = event => busy(event.target, async () => {

    if (!activeRepo) {
        return toast('Index or select a repository first');
    }

    const functionName = $('#testFn').value.trim() || 'validate_user';


    const result = await api('/tests', {

        repo: activeRepo,
        symbol: functionName

    }, () => ({

        code:
`import pytest
from app.services.auth import ${functionName}


def test_valid_credentials():
    assert ${functionName}("alice", "correct-pw") is True


def test_wrong_password():
    assert ${functionName}("alice", "nope") is False


def test_empty_input():
    with pytest.raises(ValueError):
        ${functionName}("", "")


def test_max_length_boundary():
    assert ${functionName}("a"*255, "pw") is False`,

        passed: 4,
        failed: 0,
        before: 48,
        after: 86

    }));


    $('#testOut').innerHTML = `

        <h2>Generated tests</h2>

        <pre>${esc(result.code)}</pre>

        <div>
            <span class="pill ok">
                ${result.passed} passed
            </span>

            <span class="pill">
                ${result.failed} failed
            </span>
        </div>

        <table>

            <tr>
                <th>Coverage</th>
                <th>Before</th>
                <th>After</th>
            </tr>

            <tr>
                <td>${esc(functionName)}()</td>
                <td>${result.before}%</td>
                <td>${result.after}%</td>
            </tr>

        </table>

    `;

});


/* =========================================
   INITIALIZATION
   ========================================= */

applyPrefs();

renderRepos();

