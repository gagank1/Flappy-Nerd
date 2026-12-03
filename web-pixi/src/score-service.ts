import { AuthClient, defaultStorage } from '@convex-dev/auth/browser';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api';

const url: string | undefined = import.meta.env.VITE_CONVEX_URL;
function http(token?: string) {
  if (!url) throw new Error('Scores are unavailable. Please try again later.');
  return new ConvexHttpClient(url, { auth: token, logger: false,
    fetch: (input, options) => fetch(input, { ...options, signal: AbortSignal.timeout(15000) }),
  });
}

const session = new AuthClient({
  mode: 'spa', storage: defaultStorage(), storageNamespace: url ?? 'blinky-offline',
  authApi: {
    refreshSession: refreshToken => http().mutation(api.auth.refreshSession, { refreshToken }),
    signOut: async refreshToken => { await http().mutation(api.auth.signOut, { refreshToken }); },
  },
});
export const sessionReady = session.init();
export const watchSession = session.subscribe;
function claims(token: string): { sub: string; exp: number } {
  const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(payload));
}
export function sessionId() {
  const token = session.getAccessToken();
  return token ? claims(token).sub : null;
}
export const signOut = session.signOut;
export const listScores = () => http().query(api.scores.topTen, {});

async function signedClient() {
  await sessionReady;
  let token = session.getAccessToken();
  if (!token) throw new Error('Sign in to save a score.');
  // The HTTP client is scoped to this request. Convex verifies the token.
  if (claims(token).exp * 1000 < Date.now() + 30000) {
    token = await session.fetchAccessToken({ forceRefreshToken: true });
    if (!token) throw new Error('Sign in again to save your score.');
  }
  return http(token);
}
export async function myProfile() {
  return (await signedClient()).query(api.scores.me, {});
}
export type Player = NonNullable<Awaited<ReturnType<typeof myProfile>>>;
export async function saveScore(playerId: Player['id'], score: number) {
  const previousBest = await (await signedClient()).mutation(api.scores.submitScore, {
    score, expectedUser: playerId, returnPreviousBest: true,
  });
  return { highScore: Math.max(previousBest, score), newHighScore: score > previousBest };
}

function passkeyError(code: string) {
  if (code === 'USERNAME_TAKEN') return new Error('That username is already taken.');
  if (code.startsWith('USERNAME_')) return new Error('Choose a username of 1–100 characters without surrounding spaces or control characters.');
  return new Error('The passkey could not be verified. Please try again.');
}
export async function authenticate(username: string | null, score: number, signal: AbortSignal) {
  if (!window.PublicKeyCredential || !window.isSecureContext) throw new Error('This browser does not support passkeys here.');
  const client = http();
  if (username !== null) {
    const start = await client.mutation(api.auth.startSignInWithUsernamePasskey, { username });
    signal.throwIfAborted();
    if (!start.success) throw passkeyError(start.userError.error);
    if (start.step !== 'register') throw passkeyError('USERNAME_TAKEN');
    const credential = await startRegistration({ optionsJSON: start.options as PublicKeyCredentialCreationOptionsJSON });
    signal.throwIfAborted();
    const { clientDataJSON, attestationObject, transports } = credential.response;
    const result = await client.mutation(api.scores.register, { username, score, response: {
      id: credential.id, rawId: credential.rawId, type: credential.type, clientExtensionResults: {},
      response: { clientDataJSON, attestationObject, transports },
    } });
    if (result.status !== 'complete') throw passkeyError(result.userError.error);
    await session.setSession(result.tokens);
    return result.newHighScore;
  } else {
    const start = await client.mutation(api.auth.startAutofillSignInWithUsernamePasskey, {});
    signal.throwIfAborted();
    const credential = await startAuthentication({ optionsJSON: start.options as PublicKeyCredentialRequestOptionsJSON });
    signal.throwIfAborted();
    const result = await client.mutation(api.scores.signIn, { score, response: {
      id: credential.id, rawId: credential.rawId, type: credential.type,
      clientExtensionResults: {}, response: credential.response,
    } });
    if (result.status !== 'complete') throw passkeyError(result.userError.error);
    await session.setSession(result.tokens);
    return result.newHighScore;
  }
}
