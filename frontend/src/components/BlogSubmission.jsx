import { useEffect, useState } from 'react';
import { blogApi } from '../api/index.js';
import { useAuthStore } from '../store/authStore.js';
import { useAuthUiStore } from '../store/authUiStore.js';

const labels = { PENDING: 'Awaiting review', PUBLISHED: 'Published', REJECTED: 'Not published' };

function StoryForm({ open }) {
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [submissions, setSubmissions] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [listError, setListError] = useState('');
    const [confirmation, setConfirmation] = useState('');

    useEffect(() => {
        if (!open) return undefined;
        let active = true;
        blogApi.submissions().then(({ data }) => {
            if (active) {
                setSubmissions(data.data);
                setListError('');
            }
        }).catch(() => {
            if (active) setListError('Could not load your recent submissions. Reopen this panel to retry.');
        });
        return () => { active = false; };
    }, [open, confirmation]);

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        setConfirmation('');
        try {
            await blogApi.submit({ title, body });
            setTitle('');
            setBody('');
            setConfirmation('Story submitted. It will appear on the blog if approved.');
        } catch (failure) {
            setError(failure.response?.data?.message || 'Could not submit your story. Try again.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <form onSubmit={submit}>
                <label htmlFor="blog-title">Story title</label>
                <input id="blog-title" className="form-input" required minLength={8} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} />
                <label htmlFor="blog-story">Your story</label>
                <textarea id="blog-story" className="form-input" required minLength={100} maxLength={10000} rows={7} value={body}
                    aria-describedby="blog-rules" onChange={(event) => setBody(event.target.value)} />
                <p id="blog-rules">Use 100 to 10,000 characters of plain text. Leave out HTML, links, private details, and promotional or abusive content. OpenAI screens the story text for safety, and an admin reviews it before publication.</p>
                {error && <p role="alert">{error}</p>}
                {confirmation && <p role="status">{confirmation}</p>}
                <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit for review'}</button>
            </form>
            {listError && <p role="status">{listError}</p>}
            {submissions.length > 0 && (
                <section className="blog-submission-history">
                    <h3>Your recent submissions</h3>
                    <ul>{submissions.map((item) => <li key={item.id}>{item.title} · {labels[item.status]}</li>)}</ul>
                </section>
            )}
        </>
    );
}

export default function BlogSubmission() {
    const userId = useAuthStore((state) => state.user?.id);
    const openAuth = useAuthUiStore((state) => state.openAuth);
    const [open, setOpen] = useState(false);
    return (
        <details className="blog-submission card" onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>Write a travel story</summary>
            <p>Share a trip you took, what you spent, or a tip that would help other travellers.</p>
            {userId ? (
                <StoryForm key={userId} open={open} />
            ) : (
                <button className="btn btn-primary" type="button" onClick={() => openAuth('login')}>Sign in to submit</button>
            )}
        </details>
    );
}
