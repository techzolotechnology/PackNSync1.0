# Trip Pakki Hai — consented group pilot kit

Use this kit only after the Phase 1 release, privacy, support, and link gates in [the phase plan](./phase2-security-and-pilot-preparation.md) have passed. This is a research template; no participants have been recruited or tested yet.

## Pilot question

Can a group use one shared poll to agree on a departure date and a workable per-person cost, then move into a shared expense plan without an organizer manually chasing every vote?

## Recruitment and consent

- Recruit 5–10 real groups, ideally 3–8 people per group, who already have a trip decision to make. Do not count a single-person walkthrough as a group pilot.
- Before testing, tell each participant: “We’re evaluating PickAndSync’s group trip decision flow. Participation is optional. You may stop at any time. Please don’t enter identity documents, payment details, private contact information, or anything you don’t want stored in the service. We’ll record only anonymous group-level task outcomes and feedback. We won’t record this session.”
- Obtain an explicit yes from each participant before observing. If anyone declines, stop observing that person and do not include their votes or feedback in research notes.
- Use the normal public product only for ordinary user actions after Phase 1 is ready. No security payloads, payment attempts, KYC uploads, or admin access in this pilot.

## Facilitator script (about 20 minutes)

1. Ask the organizer to create a Trip Pakki Hai poll for a real upcoming group decision. Let them choose the trip title, up to eight dates, group size, target cost per person, shared cost, individual extra cost, and vote deadline without coaching.
2. Ask the organizer to share the link using their own device. Record “share attempted” only; do not claim delivery until a participant confirms receipt.
3. Ask at least two consenting group members to open the link and cast their own date/budget vote. Do not ask for anyone’s phone number, email, full name, private messages, or individual budget in the research notes.
4. Ask the organizer to read the aggregate result and explain what they would do next. Observe whether they understand the selected date, confirmed group count, and per-person estimate.
5. Ask the organizer to open the expense splitter from the decision flow. Do not add actual payment credentials or settle real money during the study.
6. Ask each participant separately: “What was clear?”, “Where did you hesitate?”, and “Would you use this for your next group trip? Why or why not?”

## Anonymous outcome sheet

Use one row per group. Keep cohort IDs random and do not include trip titles, participant names, contact details, vote text, or budget amounts.

| Cohort ID | Participants consented | Poll created | Share confirmed received | 2+ votes within 48h | Target reached | Splitter opened | Organizer says reuse | Repeat use within 30d | Main friction (coded) | Severity/privacy issue |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `G01` |  |  |  |  |  |  |  |  |  |  |

Use only coded friction themes such as `invite`, `date`, `cost clarity`, `vote`, `result`, `splitter`, or `trust`. Delete a row if consent is withdrawn, except where minimal retention is needed to honor a safety or legal obligation.

## Decision rules

- Activation: at least 6 of 10 groups receive two or more votes within 48 hours.
- Decision utility: at least 4 of 10 groups reach their stated target and open the splitter before the poll closes.
- Repeat intent: at least 5 of 10 organizers say they would use it again; report actual 30-day repeat use separately.
- Safety: zero severe privacy leaks, unauthorized access, or incorrect cost calculations. Pause recruitment and remediate any severe issue.
- These are directional thresholds for this small pilot, not market benchmarks. If fewer than 10 groups complete the tasks, report counts and limitations without generalizing.

## Closeout checklist

- Report cohort size, task completion counts, time-to-two-votes, target reach, splitter opens, reuse intent, and 30-day repeat use separately.
- Summarize friction themes without quoting identifiable content.
- Confirm no payment was made and no KYC document was collected.
- Record consent withdrawals and safety incidents without storing unnecessary personal details.
- List product changes and repeat the affected tests before inviting more groups.
- Do not claim product-market fit, organic growth, or retention from this pilot alone.
