import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  users: defineTable({ highScore: v.number(), negativeBestTime: v.number() })
    .index('by_score_and_time', ['highScore', 'negativeBestTime']),
});
