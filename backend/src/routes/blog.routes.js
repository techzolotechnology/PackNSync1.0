import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../utils/AppError.js';
import { prisma } from '../utils/prisma.js';
import { logAdminAction } from '../utils/audit.js';
import { screenBlogDraft, validateBlogDraft } from '../utils/blogModeration.js';

export const blogRouter = Router();
export const adminBlogRouter = Router();

const limit = 20;
const publicFields = { id: true, title: true, publishedAt: true };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const submitLimit = {
    windowMs: 60 * 60 * 1000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'You have reached the story submission limit. Try again later.' },
};
const limitByIp = rateLimit({ ...submitLimit, limit: 20 });
const limitByAccount = rateLimit({ ...submitLimit, limit: 5, keyGenerator: (req) => req.user.id });
const blogJson = express.json({ limit: '64kb', inflate: false });

const noCache = (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
};

function requireSignedJson(req, _res, next) {
    if (!req.headers.authorization?.startsWith('Bearer ') || !req.is('application/json')) {
        throw new AppError('Sign in and submit using the story form.', 403);
    }
    next();
}

function pageNumber(value) {
    return Math.min(1000, Math.max(1, Math.floor(Number(value) || 1)));
}

blogRouter.use(noCache);
adminBlogRouter.use('/blog/posts', noCache);

blogRouter.get('/posts', async (req, res) => {
    const page = pageNumber(req.query.page);
    const posts = await prisma.travelBlogPost.findMany({
        where: { status: 'PUBLISHED' }, select: publicFields, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit, take: limit + 1,
    });
    res.json({ success: true, data: { posts: posts.slice(0, limit), hasMore: posts.length > limit } });
});

blogRouter.get('/posts/:id', async (req, res) => {
    const { id } = req.params;
    if (!uuid.test(id)) throw new AppError('Story not found.', 404);
    const post = await prisma.travelBlogPost.findFirst({
        where: { id, status: 'PUBLISHED' }, select: { ...publicFields, body: true },
    });
    if (!post) throw new AppError('Story not found.', 404);
    res.json({ success: true, data: post });
});

blogRouter.get('/submissions', authenticate, async (req, res) => {
    const posts = await prisma.travelBlogPost.findMany({
        where: { authorId: req.user.id }, select: { ...publicFields, status: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit,
    });
    res.json({ success: true, data: posts });
});

blogRouter.post('/submissions', limitByIp, requireSignedJson, authenticate, limitByAccount, blogJson, async (req, res) => {
    const draft = validateBlogDraft(req.body);
    const screening = await screenBlogDraft(draft);
    if (screening === 'FLAGGED') {
        throw new AppError('Your story did not pass the content safety check. Review it and try again.', 422);
    }
    const post = await prisma.travelBlogPost.create({
        data: { ...draft, authorId: req.user.id, screened: screening === 'CLEAR' },
        select: { id: true, title: true, status: true, createdAt: true },
    });
    res.status(201).json({ success: true, data: post });
});

adminBlogRouter.get('/blog/posts', async (req, res) => {
    const status = req.query.status === 'PUBLISHED' ? 'PUBLISHED' : 'PENDING';
    const page = pageNumber(req.query.page);
    const posts = await prisma.travelBlogPost.findMany({
        where: { status },
        select: { ...publicFields, body: true, createdAt: true, screened: true, status: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit, take: limit + 1,
    });
    res.json({ success: true, data: { posts: posts.slice(0, limit), hasMore: posts.length > limit } });
});

adminBlogRouter.patch('/blog/posts/:id', requireSignedJson, async (req, res) => {
    const { id } = req.params;
    if (!uuid.test(id)) throw new AppError('Story not found.', 404);
    const action = req.body?.action;
    if (!['publish', 'reject', 'unpublish'].includes(action)) throw new AppError('Invalid review action.', 400);
    const publish = action === 'publish';
    const { count } = await prisma.travelBlogPost.updateMany({
        where: { id, status: action === 'unpublish' ? 'PUBLISHED' : 'PENDING' },
        data: { status: publish ? 'PUBLISHED' : 'REJECTED', publishedAt: publish ? new Date() : null },
    });
    if (!count) throw new AppError('The story changed. Refresh and try again.', 409);
    await logAdminAction(req, {
        action: 'BLOG_' + action.toUpperCase(), targetType: 'TRAVEL_BLOG', targetId: id,
        summary: 'Updated a community travel story.',
    });
    res.json({ success: true });
});
