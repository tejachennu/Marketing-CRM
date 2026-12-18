# Skylark Immigration Solutions website

The website of Skylark Immigration Solutions (Nangal, Punjab), built with Next.js from the laptop and
mobile design. One page: hero, services, IELTS / PTE coaching, countries, why choose us, success stories,
about, contact form, footer. It works from 320 px phones to wide screens with no sideways scroll.

It is its own app. It does not share code with the WAMA CRM app around it (the CRM's `tsconfig.json`
leaves `sites/` out).

## Run it

```bash
cd sites/skylark-immigration
npm install
npm run dev          # http://localhost:3000
```

Checks before a release:

```bash
npm test             # form rules (node --test)
npm run typecheck
npm run build
```

## Change the words, numbers and pictures

- **All text** (phone numbers, address, services, countries, stories, About Us, footer links) is in
  `lib/site.ts`. Change it there, nothing else needs to change.
- **Pictures** are in `public/images/` (success stories in `public/images/stories/`). To add a story,
  put the photo there and add a line to `STORIES` in `lib/site.ts`.
- **Flags** are in `public/flags/` (round SVGs from the `flag-icons` package, MIT licence).
- Colours and fonts are in `app/globals.css` (`@theme`) and `app/layout.tsx`.

## The "Send Message" form

The form posts to `/api/enquiry`. It checks the name and a 10-digit Indian mobile number, stops bots with
a hidden field and allows 5 messages in 10 minutes per address. Every "Visa Enquiry", "IELTS Enquiry",
country card and footer link scrolls to the form and fills the Message box with that topic.

Where a message goes is set with environment variables (see `.env.example`; values go in Vercel or
`.env.local`, never in the repo). Set at least one:

1. **WAMA CRM**: `WAMA_API_KEY`, an API key from WAMA CRM → Settings → API keys with the scope
   "leads: write". Each enquiry becomes a deal in the Sales Pipeline (source "website"), so the Sales
   Pipeline add-on must be on in that workspace.
2. **Email**: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (and optionally `SMTP_FROM`,
   `ENQUIRY_EMAIL_TO`). Gmail needs an app password.

If both are set, a message counts as sent when either one works. With neither set, the form tells the
visitor to call instead.

## Put it online (Vercel)

1. In Vercel, **Add New → Project**, pick this GitHub repository.
2. **Root Directory**: `sites/skylark-immigration`. Framework: Next.js (found by itself).
3. Add the environment variables above.
4. Deploy, then add the domain `www.skylarkimmigration.in` (and `skylarkimmigration.in`) under
   **Settings → Domains** and set the DNS records Vercel shows.

Old addresses keep working: `/index.html` → `/`, `/about.html` → About Us, `/contact.html` → Contact,
`/visaenq.php` and `/ieltsenq.php` → the form with the topic filled in.
