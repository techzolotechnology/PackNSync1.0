import { useEffect, useState } from 'react';
import { blogApi } from '../../api/index.js';

export default function AdminBlog() {
    const [status, setStatus] = useState('PENDING');
    const [page, setPage] = useState(1);
    const [version, setVersion] = useState(0);
    const [result, setResult] = useState(null);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [feedback, setFeedback] = useState('');

    useEffect(() => {
        let active = true;
        setResult(null);
        setLoadError('');
        blogApi.reviewQueue(status, page).then(({ data }) => {
            if (active) setResult(data.data);
        }).catch(() => {
            if (active) setLoadError('Could not load stories.');
        });
        return () => { active = false; };
    }, [status, page, version]);

    async function review(id, action) {
        if (saving) return;
        setSaving(true);
        setFeedback('');
        try {
            await blogApi.review(id, action);
            setResult((current) => current && { ...current, posts: current.posts.filter((post) => post.id !== id) });
            setFeedback(action === 'publish' ? 'Story published.' : 'Story removed from the queue or blog.');
            setVersion((current) => current + 1);
        } catch (error) {
            setFeedback(error.response?.data?.message || 'Could not update this story.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="admin-panel">
            <div className="admin-panel-head">
                <div><h2>Blog moderation</h2><p>Read each story before publishing. Check for personal details, harmful content, and spam.</p></div>
                <label>
                    Stories{' '}
                    <select className="form-input" value={status} disabled={saving} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
                        <option value="PENDING">Awaiting review</option>
                        <option value="PUBLISHED">Published</option>
                    </select>
                </label>
            </div>
            <div className="admin-panel-body">
                {feedback && <p role="status">{feedback}</p>}
                {loadError ? (
                    <p role="alert">{loadError} <button className="btn btn-ghost btn-sm" type="button" onClick={() => setVersion(version + 1)}>Retry</button></p>
                ) : !result ? <p role="status">Loading stories…</p> : !result.posts.length ? <p>No stories on this page.</p> : (
                    <div style={{ display: 'grid', gap: '1rem' }}>
                        {result.posts.map((post) => (
                            <article key={post.id} className="card" style={{ padding: '1rem' }}>
                                <h3 style={{ overflowWrap: 'anywhere' }}>{post.title}</h3>
                                <p>{post.screened ? 'Automated screening completed' : 'Automated screening unavailable. Manual safety review required.'}</p>
                                <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{post.body}</p>
                                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1rem' }}>
                                    {status === 'PENDING' ? (
                                        <>
                                            <button className="btn btn-primary btn-sm" type="button" disabled={saving} onClick={() => review(post.id, 'publish')}>Publish after review</button>
                                            <button className="btn btn-ghost btn-sm" type="button" disabled={saving} onClick={() => review(post.id, 'reject')}>Reject</button>
                                        </>
                                    ) : <button className="btn btn-ghost btn-sm" type="button" disabled={saving} onClick={() => review(post.id, 'unpublish')}>Unpublish</button>}
                                </div>
                            </article>
                        ))}
                    </div>
                )}
                <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
                    {page > 1 && <button className="btn btn-ghost btn-sm" type="button" disabled={saving} onClick={() => setPage(page - 1)}>Previous</button>}
                    {result?.hasMore && <button className="btn btn-ghost btn-sm" type="button" disabled={saving} onClick={() => setPage(page + 1)}>Next</button>}
                </div>
            </div>
        </section>
    );
}
