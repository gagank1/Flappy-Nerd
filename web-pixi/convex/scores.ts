import { getAuthUserId } from '@convex-dev/auth/server';
import type { FinishSignUpResult, FinishSignInResult } from '@convex-dev/auth/methods/username-passkey/server';
import { ConvexError, v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { api, components } from './_generated/api';
import { internalMutation, mutation, query } from './_generated/server';

function validateScore(score: number) {
  if (!Number.isSafeInteger(score) || score < 0) throw new ConvexError('Invalid score.');
}

async function recordBest(ctx: MutationCtx, id: Id<'users'>, score: number) {
  const player = await ctx.db.get('users', id);
  if (!player) throw new ConvexError('Player not found.');
  if (score <= player.highScore) return player.highScore;
  await ctx.db.patch('users', id, { highScore: score, negativeBestTime: -Date.now() });
  return score;
}

export const createUser = internalMutation({
  args: { method: v.object({ name: v.literal('usernamePasskey'), profile: v.object({}) }) },
  handler: ctx => ctx.db.insert('users', { highScore: 0, negativeBestTime: 0 }),
});

// The nested auth mutation validates the complete WebAuthn response. The outer
// transaction commits the username, credential, session, and initial best together.
export const register = mutation({
  args: { username: v.string(), response: v.any(), score: v.number() },
  handler: async (ctx, { username, response, score }): Promise<FinishSignUpResult> => {
    validateScore(score);
    const result = await ctx.runMutation(api.auth.finishSignUpWithUsernamePasskey, { username, response });
    if (result.status === 'complete' && score > 0) {
      const id = ctx.db.normalizeId('users', result.tokens.userId);
      if (!id) throw new Error('Invalid user returned by registration');
      await recordBest(ctx, id, score);
    }
    return result;
  },
});

export const signIn = mutation({
  args: { response: v.any(), score: v.number() },
  handler: async (ctx, { response, score }): Promise<FinishSignInResult> => {
    validateScore(score);
    const result = await ctx.runMutation(api.auth.finishSignInWithUsernamePasskey, { response });
    if (result.status === 'complete' && score > 0) {
      const id = ctx.db.normalizeId('users', result.tokens.userId);
      if (!id) throw new Error('Invalid user returned by sign-in');
      await recordBest(ctx, id, score);
    }
    return result;
  },
});

export const submitScore = mutation({
  args: { score: v.number(), expectedUser: v.optional(v.id('users')) },
  handler: async (ctx, { score, expectedUser }) => {
    validateScore(score);
    const id = await getAuthUserId(ctx);
    if (!id || (expectedUser && id !== expectedUser)) throw new ConvexError('Sign in with the player who earned this score.');
    return recordBest(ctx, id, score);
  },
});

export const me = query({
  args: {},
  handler: async ctx => {
    const id = await getAuthUserId(ctx);
    const user = id && await ctx.db.get('users', id);
    if (!user) return null;
    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId: user._id });
    return { id: user._id, username: username!, highScore: user.highScore };
  },
});

export const topTen = query({
  args: {},
  handler: async ctx => {
    const players = await ctx.db.query('users').withIndex('by_score_and_time',
      q => q.gt('highScore', 0)).order('desc').take(10);
    return await Promise.all(players.map(async player => ({
      username: (await ctx.runQuery(components.authUsername.public.getUsername, { userId: player._id }))!,
      highScore: player.highScore,
    })));
  },
});
