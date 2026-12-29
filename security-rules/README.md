# House security rules

Opengrep rules of our own, run by `.github/workflows/security.yml` on top of the registry configs.

| Level     | Effect                                                               |
| --------- | -------------------------------------------------------------------- |
| `ERROR`   | fails the job: keep it for rules with no false positive on our repos |
| `WARNING` | listed, does not fail                                                |

To add a rule: write it in `rules/`, add a `ruleid:` and an `ok:` case in the fixture with the same
name in `__fixtures__/`, scan the callers before making it `ERROR`.

```bash
opengrep test --enable-interfile --config security-rules/rules security-rules/__fixtures__
```
