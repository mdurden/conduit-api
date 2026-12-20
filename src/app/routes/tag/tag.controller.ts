import { NextFunction, Request, Response, Router } from 'express';
import auth from '../auth/auth';
import getTags from './tag.service';
import { cached } from '../../cache';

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
    // The anonymous tag list is the same for every visitor and is requested
    // on every home page load, so it is served from the cache tier.
    // Personalised lists are not cached.
    const tags = userId ? await getTags(userId) : await cached('tags:anonymous', 60, () => getTags());
    res.json({ tags });
  } catch (error) {
    next(error);
  }
});

export default router;
