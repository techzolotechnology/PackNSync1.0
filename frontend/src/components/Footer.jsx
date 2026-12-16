import CustomerAppLink from './CustomerAppLink.jsx';
import { Link } from 'react-router-dom';
import { RENTAL_CITIES } from '../seo/seoConfig.js';
import './Footer.css';

const Footer = () => {
    return (
        <footer className="footer">
            <div className="container">
                <div className="footer-grid">
                    <div className="footer-brand">
                        <Link to="/" className="brand-link font-display">PickAndSync</Link>
                        <p>Travel together with shared trips and split costs — or rent a self-drive car from local hosts.</p>
                        <p className="footer-legal-name">
                            A product of <strong>TECHZOLO TECHNOLOGIES LLP</strong>
                        </p>
                    </div>

                    <div className="footer-links-group">
                        <h2>Platform</h2>
                        <ul>
                            <li><Link to="/trips">Travel Together</Link></li>
                            <li><Link to="/rentals">Cars & Bikes</Link></li>
                            <li><Link to="/destinations/">International Trips</Link></li>
                            <li><Link to="/trips/create">Post a Trip</Link></li>
                            <li><Link to="/blog/">Blog</Link></li>
                            <li><Link to="/guides/">Travel Guides</Link></li>
                            <li><Link to="/tools/trip-pakki-hai/">Trip Pakki Hai?</Link></li>
                            <li><Link to="/tools/trip-cost-splitter/">Trip Cost Splitter</Link></li>
                            <li><Link to="/waitlist">Get product updates</Link></li>
                            <li><Link to="/saved-places">My saved places</Link></li>
                            <li><Link to="/become-a-host/">Become a Host</Link></li>
                        </ul>
                    </div>

                    <div className="footer-links-group">
                        <h2>Self Drive Rentals</h2>
                        <ul>
                            {RENTAL_CITIES.map((c) => (
                                <li key={c.slug}><Link to={`/rentals/${c.slug}/`}>Car rental in {c.name}</Link></li>
                            ))}
                        </ul>
                    </div>

                    <div className="footer-links-group">
                        <h2>Company</h2>
                        <ul>
                            <li><Link to="/terms">Terms & Conditions</Link></li>
                            <li><Link to="/privacy-policy">Privacy Policy</Link></li>
                            <li><Link to="/delete-account">Delete account</Link></li>
                            <li><Link to="/refund-policy">Refund Policy</Link></li>
                            <li><Link to="/reports/new">Report a problem</Link></li>
                            <li><Link to="/helicopter-charters">Helicopter charters</Link></li>
                            <li><a href="mailto:kartikgauttam@techzolo.in">Contact Us</a></li>
                        </ul>
                    </div>

                    <div className="footer-app">
                        <h2>PickAndSync on Android</h2>
                        <p>Plan with your group and keep trip details on your phone.</p>
                        <CustomerAppLink placement="footer" className="btn btn-primary btn-sm">
                            Get it on Google Play
                        </CustomerAppLink>
                    </div>
                </div>

                <div className="footer-bottom">
                    <p>&copy; {new Date().getFullYear()} TECHZOLO TECHNOLOGIES LLP. All rights reserved.</p>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
