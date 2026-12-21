import 'express-async-errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { db } = vi.hoisted(() => ({
    db: {
        travelBlogPost: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    },
}));

vi.mock('../utils/prisma.js', () => ({ prisma: db }));
vi.mock('../utils/audit.js', () => ({ logAdminAction: vi.fn() }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, res, next) => {
        const userId = req.get('x-user-id');
        if (!userId) return res.status(401).json({ message: 'Authentication required.' });
        req.user = { id: userId, role: 'USER' };
        next();
    },
}));

const { blogRouter } = await import('./blog.routes.js');
const app = express();
app.use('/api/blog', blogRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

const validDraft = {
    title: 'A weekend with friends',
    body: 'We planned the route together, stopped for breakfast, and spent the afternoon walking around the old market. The group shared the driving and chose a quiet place to stay for the night.',
};

beforeEach(() => {
    vi.clearAllMocks();
    db.travelBlogPost.findMany.mockResolvedValue([]);
    db.travelBlogPost.findFirst.mockResolvedValue(null);
    db.travelBlogPost.create.mockResolvedValue({ id: 'post-1', title: validDraft.title, status: 'PENDING' });
    vi.stubEnv('OPENAI_API_KEY', '');
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('community blog routes', () => {
    it('rejects SQL-style and malformed public post IDs before querying the database', async () => {
        const response = await request(app).get(`/api/blog/posts/${encodeURIComponent("' OR 1=1 --")}`);

        expect(response.status).toBe(404);
        expect(response.body.message).toBe('Story not found.');
        expect(db.travelBlogPost.findFirst).not.toHaveBeenCalled();
    });

    it('requires sign-in to list private submissions', async () => {
        const response = await request(app).get('/api/blog/submissions');

        expect(response.status).toBe(401);
        expect(db.travelBlogPost.findMany).not.toHaveBeenCalled();
    });

    it('scopes a signed-in author’s submission list to that account', async () => {
        const response = await request(app).get('/api/blog/submissions').set('x-user-id', 'author-a');

        expect(response.status).toBe(200);
        expect(db.travelBlogPost.findMany.mock.calls[0][0].where).toEqual({ authorId: 'author-a' });
    });

    it('rejects HTML/script payloads before moderation or persistence', async () => {
        const response = await request(app)
            .post('/api/blog/submissions')
            .set('x-user-id', 'author-a')
            .set('Authorization', 'Bearer local-test-token')
            .set('Content-Type', 'application/json')
            .send({ ...validDraft, body: validDraft.body + ' <script>alert(1)</script>' });

        expect(response.status).toBe(400);
        expect(db.travelBlogPost.create).not.toHaveBeenCalled();
    });

    it('does not let authors set publication or ownership fields', async () => {
        const response = await request(app)
            .post('/api/blog/submissions')
            .set('x-user-id', 'author-a')
            .set('Authorization', 'Bearer local-test-token')
            .set('Content-Type', 'application/json')
            .send({ ...validDraft, status: 'PUBLISHED', authorId: 'admin' });

        expect(response.status).toBe(400);
        expect(db.travelBlogPost.create).not.toHaveBeenCalled();
    });
});
