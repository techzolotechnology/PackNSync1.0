import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { adminApi } from '../../api/index.js';

export default function AdminWaitlist() {
    const [page, setPage] = useState(1);
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [reload, setReload] = useState(0);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError(false);
        setResult(null);
        adminApi.getWaitlist(page)
            .then(({ data }) => {
                if (!active) return;
                setResult(data.data);
                setLoading(false);
            })
            .catch(() => {
                if (!active) return;
                setError(true);
                setLoading(false);
            });
        return () => { active = false; };
    }, [page, reload]);

    return (
        <section className="admin-panel" aria-labelledby="admin-waitlist-title">
            <div className="admin-panel-head">
                <div>
                    <h2 id="admin-waitlist-title">Travel waitlist</h2>
                    <p>People who agreed to receive PickAndSync product updates.</p>
                </div>
                {result && <span>{result.total} signups</span>}
            </div>
            <div className="admin-panel-body">
                {error && (
                    <div role="alert">
                        <p>Couldn’t load the waitlist. Check your admin session and try again.</p>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReload((value) => value + 1)}>Retry</button>
                    </div>
                )}
                {loading && <p role="status">Loading waitlist…</p>}
                {result && (
                    <>
                        <div className="admin-table-wrap">
                            <table className="admin-table">
                                <thead><tr>
                                    <th scope="col">Email</th><th scope="col">Home city</th>
                                    <th scope="col">Interests</th><th scope="col">Source</th>
                                    <th scope="col">Consent recorded</th><th scope="col">Joined</th>
                                </tr></thead>
                                <tbody>
                                    {result.signups.length ? result.signups.map((signup) => (
                                        <tr key={signup.id}>
                                            <td>{signup.email}</td>
                                            <td>{signup.city}</td>
                                            <td>{signup.interests.join(', ')}</td>
                                            <td>{signup.inviteSource}</td>
                                            <td>{format(new Date(signup.consentAt), 'd MMM yyyy, HH:mm')}</td>
                                            <td>{format(new Date(signup.createdAt), 'd MMM yyyy, HH:mm')}</td>
                                        </tr>
                                    )) : <tr><td colSpan="6">No waitlist signups yet.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                        <div className="admin-search-row" aria-label="Waitlist pagination">
                            <span>Page {result.page} of {result.pages}</span>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={page >= result.pages} onClick={() => setPage((value) => value + 1)}>Next</button>
                        </div>
                    </>
                )}
            </div>
        </section>
    );
}
