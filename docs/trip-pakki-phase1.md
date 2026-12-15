# Trip Pakki Hai — Phase 1

## Rollout

1. Apply the additive Prisma migration 20261215120000_guest_trip_polls using the existing backend migration pipeline. Deploy the API before the site. Verify POST /api/trips/polls returns 201 with an id for a valid test poll.
2. Enable the existing 15-minute sweeps and mail provider. Signed-in Maybe voters can opt into email in the final 24 hours. Guests can add a Google Calendar event. A forwarded WhatsApp link provides no list of recipients to contact.
3. Publish the website including the SPA fallback and sitemap. Verify /tools/trip-pakki-hai/ opens directly and with a poll fragment. Keep invitation URLs out of analytics and logs.
4. Poll events use the existing Google tag directly. Do not add a second GTM trigger for these events. Check open, created, invite_open, whatsapp, copy, voted, confirmed, updated, split in Preview and DebugView. These are actions, not proof of message delivery or completed travel.
5. Test the customer Home shortcut on an Android development client. Verify back navigation, keyboard, WhatsApp handoff, clipboard, calendar and splitter. The app loads the website in a WebView. Its session and guest key are separate from Chrome. Follow AGENTS.md before any Android release.

## Local QA — 15 December 2026

- Backend suite 211 passed. Frontend suite 10 passed. Production website build, static pages, sitemap and Expo web export passed.
- Applied migration to isolated PostgreSQL. Exercised the Express router and React planner in Chrome using separate browser contexts. Tested invalid dates, unauthenticated reminder, duplicate nicknames, changing Maybe to No, private reply isolation, deadline rejection and refresh.
- Create Manali weekend for six with two dates, ₹18,000 fixed, ₹1,200 per person and ₹5,200 target. Confirm five people on the first date. Expect 83%, ₹4,800 each, minimum five. Move cancellation slider to two. Expect ₹7,200 each. Open splitter and verify names and preservation of unrelated draft.
- Checked widths 320, 390, 768, 844 landscape and 1280, plus 24px text on compact screen. Expo web Home opened the correct URL. Tested email claiming and retry with mocked delivery.
- Fixed mismatched poll/splitter capacity, overwritten splitter draft risk, unsupported notification listener on web, deadline recheck and zero-cost display.
- Still requires live mail and analytics verification, Android device QA and deployment. No real messages, bookings or payments were made.

## Boundaries

Up to 30 responses and eight departure dates. The target is a planning goal. Confirmation is an RSVP, not a booking. Anyone with the link can participate. Browser storage identifies a vote and does not prove a unique person. Individual budgets are stored server-side. Only the voter sees their own number. Budget-fit counts appear from three confirmations. Polls are deleted by the sweep 30 days after closing. Splitter drafts are local to the browser.

## Follow-up verification

- Simulated a sixth confirmation after five friends opened the splitter. Chrome displayed the changed roster and accepted the new member into the empty split. After adding a ₹18,000 shared stay and withdrawing the new vote, the UI identified the extra member and preserved the expense. This comparison uses the poll snapshot at link creation. Refresh results and reopen from the poll to see newer replies.
- Exercised signed-in opt-in and withdrawal through Express and PostgreSQL. Two concurrent sweeps plus a repeat sweep produced exactly one message to the isolated local SMTP inbox with the expected recipient and poll link. Production delivery remains unverified.
