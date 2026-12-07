import { Link, Navigate, useParams } from 'react-router-dom';
import BlogArticleBody from '../components/BlogArticleBody.js';
import { BLOG_INDEX, SOLO_TRAVEL_POST as post } from '../seo/blog.js';
import './Destinations.css';
import './GuidePage.css';
import './BlogPage.css';

const publishedLabel = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'long',
    timeZone: 'Asia/Kolkata',
}).format(new Date(post.published));

export default function BlogPage() {
    const { slug } = useParams();

    if (!slug) {
        return (
            <div className="dst-page page-atmosphere page-enter">
                <div className="container">
                    <header className="dst-header">
                        <h1>{BLOG_INDEX.heading}</h1>
                        <p className="dst-lead">{BLOG_INDEX.description}</p>
                    </header>
                    <Link to={post.path} className="guide-list-item blog-feature">
                        <img src={post.image} alt="" />
                        <div className="blog-feature-copy">
                            <p className="guide-tags">Solo travel · India</p>
                            <h2>{post.heading}</h2>
                            <p>{post.description}</p>
                            <span className="guide-meta">{post.readMinutes} min read</span>
                        </div>
                    </Link>
                </div>
            </div>
        );
    }

    if (post.path !== `/blog/${slug}/`) return <Navigate to="/blog/" replace />;

    return (
        <div className="dst-page page-atmosphere page-enter">
            <article className="container guide-article">
                <nav className="dst-crumbs" aria-label="Breadcrumb">
                    <Link to="/blog/">Blog</Link> <span aria-hidden="true">/</span> Solo travel
                </nav>
                <header>
                    <h1>{post.heading}</h1>
                    <p className="guide-meta">
                        <time dateTime={post.published}>{publishedLabel}</time> · {post.readMinutes} min read
                    </p>
                </header>
                <img className="blog-cover" src={post.image} alt="" />
                <BlogArticleBody />
            </article>
        </div>
    );
}
