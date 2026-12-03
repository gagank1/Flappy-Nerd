import { setupConvexAuth } from '@convex-dev/auth/server';
import { setupUsernamePasskey } from '@convex-dev/auth/methods/username-passkey/server';
import { components, internal } from './_generated/api';
import { env } from './_generated/server';

const auth = setupConvexAuth({ component: components.auth });
export const { signOut, refreshSession } = auth;
const origin = env.SITE_URL ?? 'https://bird.kaushikcodes.com';
export const {
  startSignInWithUsernamePasskey, startAutofillSignInWithUsernamePasskey,
  finishSignUpWithUsernamePasskey, finishSignInWithUsernamePasskey,
} = setupUsernamePasskey(auth, {
  component: components.authPasskey,
  usernameComponent: components.authUsername,
  rpId: new URL(origin).hostname,
  origin,
  rpName: 'Blinky Bird',
}).attachUserCallbacks({ createUser: internal.scores.createUser });
