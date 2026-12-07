import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { blogApi } from '../api/index.js';

const showDate = (value) => new Date(value).toLocaleDateString('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' });

export function CommunityStories() {
    const [page, setPage] = useState(1);
    const [result, setResult] = useState(null);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        let active = true;
        setResult(null);
        setFailed(false);
        blogApi.posts(page).then(({ data }) => {
            if (active) setResult(data.data);
        }).catch(() => {
            if (active) setFailed(true);
        });
        return () => { active = false; };
    }, [page, retry]);

    return (
        <section className="blog-community">
            <h2>Community travel stories</h2>
            {failed ? (
                <p>Could not load community stories. <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetry(retry + 1)}>Retry</button></p>
            ) : !result ? (
                <p role="status">Loading stories…</p>
            ) : result.posts.length ? (
                <div className="guide-list">
                    {result.posts.map((story) => (
                        <Link key={story.id} to={'/blog/?story=' + story.id} className="guide-list-item">
                            <h3>{story.title}</h3><time className="guide-meta" dateTime={story.publishedAt}>{showDate(story.publishedAt)}</time>
                        </Link>
                    ))}
                </div>
            ) : <p>Approved stories from travellers will appear here.</p>}
            <div className="dst-actions">
                {page > 1 && <button className="btn btn-ghost" type="button" disabled={!result && !failed} onClick={() => setPage(page - 1)}>Previous</button>}
                {result?.hasMore && <button className="btn btn-ghost" type="button" onClick={() => setPage(page + 1)}>Next</button>}
            </div>
        </section>
    );
}

export function CommunityStory({ id }) {
    const [story, setStory] = useState(null);
    const [error, setError] = useState('');
    useEffect(() => {
        let active = true;
        blogApi.post(id).then(({ data }) => {
            if (active) setStory(data.data);
        }).catch((failure) => {
            if (active) setError(failure.response?.status === 404 ? 'This story is unavailable.' : 'Could not load this story. Refresh to try again.');
        });
        return () => { active = false; };
    }, [id]);

    return (
        <article className="guide-article blog-wide">
            <nav className="dst-crumbs" aria-label="Breadcrumb"><Link to="/blog/">Blog</Link></nav>
            {error ? <p role="alert">{error}</p> : !story ? <p role="status">Loading story…</p> : (
                <>
                    <header>
                        <h1>{story.title}</h1>
                        <time className="guide-meta" dateTime={story.publishedAt}>{showDate(story.publishedAt)}</time>
                    </header>
                    <p className="guide-section blog-plain-text">{story.body}</p>
                </>
            )}
        </article>
    );
}
