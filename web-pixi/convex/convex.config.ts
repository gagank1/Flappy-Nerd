import { defineApp } from 'convex/server';
import { v } from 'convex/values';
import auth from '@convex-dev/auth/convex.config.js';
import passkey from '@convex-dev/auth/components/passkey/convex.config.js';
import username from '@convex-dev/auth/components/username/convex.config.js';

const app = defineApp({ env: { SITE_URL: v.optional(v.string()) } });
app.use(auth);
app.use(passkey);
app.use(username);
export default app;
