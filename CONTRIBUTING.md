# Helping out

Thanks for looking. Small, focused changes are the easiest to say yes to.

## Add an example

No code needed. Pick a trade that isn't in [`examples`](examples) yet, such as a gym, a vet or a wedding venue.

1. Copy [`examples/hotel.json`](examples/hotel.json) and rename it.
2. Write two or three questions customers really ask.
3. Give clear, made-up answers. Please don't use a real business.
4. Open a pull request.

## Report a wrong result

[Open an issue](https://github.com/decydenhq/pagefacts/issues/new/choose) with the page address, what pagefacts said and what you expected.

## Change the code

```sh
git clone https://github.com/decydenhq/pagefacts.git
cd pagefacts
npm test
node src/cli.js decyden.com
```

There's nothing to install. Please keep it that way: we don't add dependencies.

- Add a test that fails without your change.
- Write messages a shop owner would understand.
- Every finding must say what was seen on the page. We don't add scores or guesses about rankings.
- For a bigger idea, open an issue first so nobody wastes a weekend.

Be kind. Comments that insult or harass people will be removed.
