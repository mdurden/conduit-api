import { NextFunction, Request, Response, Router } from 'express';
import auth from '../auth/auth';
import getTags from './tag.service';
import { cached, TAGS_CACHE_KEY } from '../../cache';
import { demoContentOnly } from '../../visibility';

const router = Router();

/**
 * Get top 10 popular tags
 * @auth optional
 * @route {GET} /api/tags
 * @returns tags list of tag names
 */
router.get('/tags', auth.optional, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.auth?.user?.id;
    // The tag list is the same for every visitor and is requested on every
    // home page load, so it is served from the cache tier. Article writes
    // clear it (article.controller.ts); the TTL is only a backstop. Lists are
    // per-user only in upstream's demo-only mode, and those are not cached.
    const tags =
      demoContentOnly() && userId
        ? await getTags(userId)
        : await cached(TAGS_CACHE_KEY, 60, () => getTags());
    res.json({ tags });
  } catch (error) {
    next(error);
  }
});

export default router;
