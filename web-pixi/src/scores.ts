import { WebAuthnAbortService } from '@simplewebauthn/browser';
import type { FlightPhase } from './flight';
import { authenticate, listScores, myProfile, saveScore, sessionId, sessionReady, signOut, watchSession } from './score-service';
import type { Player } from './score-service';

function element<T extends HTMLElement>(id: string) {
  return document.querySelector<T>('#' + id)!;
}

export function bindScores() {
  const board = element<HTMLDialogElement>('leaderboard-dialog');
  const account = element<HTMLDialogElement>('account-dialog');
  const home = element('home-scores');
  const results = element('result-scores');
  const save = element<HTMLButtonElement>('score-save');
  const openAccount = element('account-open');
  const status = element('account-status');
  const signIn = element<HTMLButtonElement>('passkey-signin');
  const signup = element<HTMLFormElement>('signup-form');
  const input = element<HTMLInputElement>('username');
  const logout = element<HTMLButtonElement>('sign-out');
  const table = element<HTMLTableElement>('board-table');
  const retry = element<HTMLButtonElement>('board-retry');
  const boardStatus = element('board-status');
  const prefix = 'blinky:' + (import.meta.env.VITE_CONVEX_URL ?? 'offline') + ':';
  let player: Player | null = null;
  let activeSession: string | null | undefined;
  let result: number | null = null;
  let firstLanding = false;
  let boardRequest = 0;
  let ceremony: AbortController | undefined;
  let profileVersion = 0;
  const pending = new Map<string, number>();
  const saving = new Set<string>();
  let retryTimer: number | undefined;

  function render() {
    openAccount.textContent = player?.username ?? (activeSession ? 'My account' : 'Sign in / Create account');
    element('guest-actions').hidden = !!activeSession;
    logout.hidden = !activeSession;
    save.hidden = !!activeSession;
    save.classList.toggle('game-button', firstLanding);
    save.classList.toggle('text-action', !firstLanding);
    let message = '';
    if (player) {
      message = 'Personal best: ' + player.highScore;
      if (pendingScore(player.id) !== undefined) message += ' · Save pending';
    } else if (activeSession) message = 'Loading personal best…';
    else if (firstLanding) message = 'Keep your score with a passkey.';
    element('score-message').textContent = message;
  }

  async function loadBoard() {
    const request = ++boardRequest;
    boardStatus.textContent = 'Loading…';
    table.hidden = retry.hidden = true;
    try {
      const rows = await listScores();
      if (request !== boardRequest || !board.open) return;
      const body = table.tBodies[0];
      body.replaceChildren();
      rows.forEach((row, index) => {
        const tr = body.insertRow();
        for (const value of [index + 1, row.username, row.highScore]) tr.insertCell().textContent = String(value);
      });
      table.hidden = !rows.length;
      boardStatus.textContent = rows.length ? '' : 'No scores yet';
    } catch {
      if (request !== boardRequest || !board.open) return;
      boardStatus.textContent = 'Couldn’t load the leaderboard.';
      retry.hidden = false;
    }
  }
  element('leaderboard-open').onclick = () => { board.showModal(); void loadBoard(); };
  retry.onclick = loadBoard;

  // Persist pending bests per tab and account. Each tab can retry independently.
  function pendingScore(key: string) {
    if (pending.has(key)) return pending.get(key);
    try {
      const value = sessionStorage.getItem(prefix + 'pending:' + key);
      if (value !== null && Number.isSafeInteger(Number(value))) return Number(value);
    } catch { /* Storage is optional. */ }
    return undefined;
  }
  function remember(key: string, value: number) {
    const best = Math.max(value, pendingScore(key) ?? 0);
    pending.set(key, best);
    try { sessionStorage.setItem(prefix + 'pending:' + key, String(best)); } catch { /* Memory still works. */ }
  }
  function forget(key: string) {
    pending.delete(key);
    try { sessionStorage.removeItem(prefix + 'pending:' + key); } catch { /* Memory already cleared. */ }
  }
  function retryLater() {
    if (retryTimer !== undefined) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined;
      reconnect();
    }, 15000);
  }
  async function flush() {
    if (!player || saving.has(player.id)) return;
    const id = player.id;
    const score = pendingScore(id);
    if (score === undefined) return;
    saving.add(id);
    let success = false;
    try {
      const best = await saveScore(id, score);
      if (player?.id === id) player.highScore = Math.max(player.highScore, best);
      if ((pendingScore(id) ?? 0) <= best) forget(id);
      success = true;
    } catch { retryLater(); }
    finally { saving.delete(id); render(); }
    if (success && player?.id === id && pending.has(id)) void flush();
  }

  function restore(force = false) {
    const id = sessionId();
    if (!force && id === activeSession) return;
    const version = ++profileVersion;
    if (id !== activeSession) player = null;
    activeSession = id;
    render();
    if (!id) return;
    void myProfile().then(profile => {
      if (sessionId() !== id || version !== profileVersion) return;
      if (!profile) { void signOut(); return; }
      if (player?.id === profile.id) profile.highScore = Math.max(player.highScore, profile.highScore);
      player = profile;
      const sessionKey = 'session:' + id;
      const waiting = pendingScore(sessionKey);
      if (waiting !== undefined) { remember(profile.id, waiting); forget(sessionKey); }
      void flush();
      render();
    }).catch(retryLater);
  }
  function reconnect() {
    if (player) void flush();
    else if (activeSession) restore(true);
  }
  window.addEventListener('online', reconnect);
  watchSession(() => restore());
  void sessionReady.then(() => restore()).catch(() => render());

  function open() {
    status.textContent = '';
    input.value = '';
    account.showModal();
  }
  openAccount.onclick = save.onclick = open;
  account.addEventListener('close', () => {
    ceremony?.abort();
    WebAuthnAbortService.cancelCeremony();
  });
  async function login(username: string | null) {
    if (ceremony) return;
    const action = new AbortController();
    ceremony = action;
    signIn.disabled = input.disabled = signup.querySelector('button')!.disabled = true;
    status.textContent = 'Waiting for passkey…';
    try {
      await authenticate(username, result ?? 0, action.signal);
      if (!action.signal.aborted) account.close();
    } catch (error) {
      if (!action.signal.aborted) {
        status.textContent = error instanceof Error && ['NotAllowedError', 'AbortError'].includes(error.name)
          ? 'Passkey request cancelled. You can try again.'
          : error instanceof Error && error.name === 'Error' && !error.message.includes('[CONVEX')
            ? error.message : 'Couldn’t complete sign-in. Please try again.';
      }
    } finally {
      ceremony = undefined;
      signIn.disabled = input.disabled = signup.querySelector('button')!.disabled = false;
    }
  }
  signIn.onclick = () => void login(null);
  signup.onsubmit = event => { event.preventDefault(); void login(input.value); };
  logout.onclick = async () => { await signOut(); account.close(); };

  return {
    dialogOpen: () => board.open || account.open,
    land(score: number) {
      result = score;
      firstLanding = false;
      const owner = sessionId();
      if (owner) {
        // Capture even when session restoration is still in flight.
        if (player && activeSession === owner) {
          if (score > player.highScore) remember(player.id, score);
          void flush();
        } else if (score > 0) {
          remember('session:' + owner, score);
          restore(true);
        }
      } else {
        try {
          firstLanding = !localStorage.getItem('blinky:save-invited');
          localStorage.setItem('blinky:save-invited', '1');
        } catch { firstLanding = true; }
      }
      render();
    },
    showPhase(phase: FlightPhase) {
      home.hidden = phase !== 'ready';
      results.hidden = phase !== 'landed';
      if (phase === 'ready') { result = null; firstLanding = false; }
    },
  };
}
