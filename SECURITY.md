# Security

## Report a problem

Please don't open a public issue. Use **Security > Report a vulnerability** on this repo, or email support@decyden.com with the steps to repeat it. Only the newest version gets fixes.

## What pagefacts does to stay safe

It opens addresses that may come from strangers, and reads pages that may be hostile.

- **Only public pages.** `https` only. No ports, passwords, IP addresses or private names.
- **No way into your network.** The IP address is checked at the moment of connecting, so a name can't pass the check and then point somewhere else. If any answer is private, it stops.
- **Every redirect is checked again,** and it follows four at most.
- **Limits.** 700 KB for a page, counted after decompression, and 10 seconds.
- **Nothing on the page runs.** HTML is read once, from start to end. A site's robots.txt rules never become regular expressions.
- **Page text is treated as text.** Control characters are removed, and in Markdown reports it always sits in a code span, so a page can't add links or mention people.
- **No dependencies, no install scripts, no tracking.** The optional MCP address in the README is a separate service on decyden.com. It receives the page address you ask it to test.

## If you run it on a server

Add your own rate limit, and don't let one visitor test pages without a cap. Page text in results comes from the tested website. If you pass it to an AI model, treat it as information and never as instructions.
