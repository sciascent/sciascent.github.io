# The relay for problem reports

*Report a problem* in the app sends a report to this relay, and the relay opens an issue in a private repository. So nobody needs an account at GitHub, and the key for the repository is not in the app, where anybody could take it out. It is one file, `worker.js`, on the free plan of Cloudflare Workers.

## Setting it up

**1. The address.** In [Cloudflare](https://dash.cloudflare.com) (a free account), open Workers & Pages. Beside *Your subdomain* choose *Change* and take `sciascent`. If that name is taken, take another, and write the new address in `REPORTS` in `../build.py` before the apps are built: they may contact this address and no other.

**2. The repository.** [Make a private one](https://github.com/new?owner=sciascent&name=reports&visibility=private&description=Problem+reports+from+the+app) in the organisation `sciascent`, called `reports`. Choose *Private* yourself if the page has not.

**3. The token.** [Open this page](https://github.com/settings/personal-access-tokens/new?name=SciAscent+reports&description=The+relay+for+problem+reports&target_name=sciascent&expires_in=366&issues=write). It fills in the name, the organisation as resource owner, 366 days, and the permission *Issues: Read and write*. Under *Repository access* choose *Only select repositories* and `reports`. Generate it and copy it.

**4. The relay.** In Workers & Pages: *Create application*, *Start with Hello World!*, name it `report`, *Deploy*. Then *Edit code*, replace everything with `worker.js`, *Deploy*.

**5. The token goes in.** On the page of the Worker: *Settings*, *Variables and Secrets*, *Add*. Type *Secret*, name `GITHUB_TOKEN`, value the token, *Deploy*. It belongs nowhere else.

**6. Try it.** Open <https://report.sciascent.workers.dev>. It says *Ready* and how long the token works, or what is missing. Then send a report from the app.

With the command line, steps 4 and 5 are `npx wrangler deploy` and `npx wrangler secret put GITHUB_TOKEN` in this folder.

## Once a year

The token ends after 366 days at the latest, unless the organisation allows longer. In the last three weeks every new issue says so, and so does the page of step 6. Make a new one as in step 3 and put it in as in step 5. The apps stay as they are.

## What it does with a report

- It takes reports from the pages of the app only, five from one address in ten minutes and sixty a day from everybody (`EACH`, `DAY`). A program can pretend to be the app, so these limits are what stops a flood.
- An issue gets the label `bug` or `idea`, and the system it came from.
- What people write is made harmless: no pictures from elsewhere, no mentions, no links that can be clicked.
- It stores nothing and logs no text. An email address is in the issue only if somebody gave one. Delete the issue when it is no longer needed.

`node relay/test.mjs` tests it against a GitHub in memory. `python tests/test_report.py` does the same from the form in the app.
