const activeDemo = document.body.dataset.demo || 'demo-a';
const sessionStateEl = document.getElementById('sessionState');
const sessionStateText = document.getElementById('sessionStateText');
const authForm = document.getElementById('authForm');
const authBtn = document.getElementById('authBtn');
const viewportLabel = document.getElementById('viewportLabel');
const resourceChips = document.getElementById('resourceChips');
const memberContent = document.getElementById('memberContent');

const POLL_INTERVAL_MS = 1000;
let pollInFlight = false;

function makeChip(text, active) {
  const span = document.createElement('span');
  span.className = `chip ${active ? 'on' : 'off'}`;
  span.textContent = text;
  return span;
}

function applyState(state) {
  const loggedIn = Boolean(state.logged_in);

  if (sessionStateEl && sessionStateText) {
    sessionStateEl.className = `session-state ${loggedIn ? 'in' : 'out'}`;
    sessionStateText.textContent = loggedIn ? 'Logged In' : 'Logged Out';
  }

  if (authForm && authBtn) {
    authForm.action = loggedIn ? '/logout' : '/login';
    authBtn.textContent = loggedIn ? 'Log Out' : 'Log In';
    authBtn.className = loggedIn ? 'btn' : 'btn active';
  }

  if (viewportLabel) {
    viewportLabel.textContent = loggedIn ? 'Private Group (Member)' : 'Access Denied (Guest)';
  }

  if (memberContent) {
    memberContent.hidden = !loggedIn;
  }

  if (resourceChips) {
    if (activeDemo === 'demo-b') {
      resourceChips.replaceChildren(
        ...(loggedIn
          ? [makeChip('iframe 1', true), makeChip('iframe 2', true), makeChip('iframe 3', true)]
          : [makeChip('0 iframes', false)])
      );
    } else {
      resourceChips.replaceChildren(makeChip(loggedIn ? '2 MB JS' : '2 kB JS', loggedIn));
    }
  }

  document.querySelectorAll('[data-cookie-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cookieMode === state.cookie_mode);
  });

  document.querySelectorAll('[data-random-delay]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.randomDelay === (state.random_delay ? '1' : '0'));
  });

  document.querySelectorAll('[data-sec-fetch]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.secFetch === (state.sec_fetch ? '1' : '0'));
  });

  document.querySelectorAll('[data-coop]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.coop === (state.coop ? '1' : '0'));
  });
}

async function pollState() {
  if (pollInFlight) return;
  pollInFlight = true;
  try {
    const resp = await fetch('/api/state', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!resp.ok) return;
    const state = await resp.json();
    applyState(state);
  } catch {
    // Ignore transient network errors while polling.
  } finally {
    pollInFlight = false;
  }
}

document.querySelectorAll('form[data-async-form]').forEach((form) => {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        credentials: 'same-origin',
      });
      await pollState();
    } catch {
      form.submit();
    }
  });
});

setInterval(pollState, POLL_INTERVAL_MS);
