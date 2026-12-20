/**
 * Content visibility.
 *
 * Upstream shows anonymous visitors only content written by seeded "demo"
 * users (plus, when logged in, the caller's own). That is a moderation feature
 * of the public demo site: on a real deployment it hides everything created
 * through the API, which breaks the RealWorld spec and the smoke and load
 * tests. Here it is opt-in: CONTENT_VISIBILITY=demo-only restores upstream
 * behaviour; anything else shows all content.
 */
export const demoContentOnly = (): boolean => process.env.CONTENT_VISIBILITY === 'demo-only';
