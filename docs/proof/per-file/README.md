# Per-file verifier brief
Repo ~/code/MomemTUM, branch plan-final at 3fb552d (pushed). You own exactly ONE file (named in your prompt). Read-only: do not edit, do not commit, never read twin/.env.local, never call PangeAI/save_shapes.

Rules: brief_rules.md and RULES.md in /private/tmp/claude-501/s/999195076921/scratchpad/build/, and docs/TWIN-DATA.md. The twin shows only what the backend computed; every number on screen carries a source (PangeAI call_id whose reply holds that value, `computed:<script>`, or `assumption`, visibly tagged). No made-up numbers, no overclaims, no dead code, no swallowed errors.

Do: read your file fully and whatever it imports/reads; run a concrete check that exercises it (pytest for its tests, a node/python one-liner, `cd twin && npm run build`, or evaluate it against the JSON it reads). Write a verdict to /private/tmp/claude-501/s/999195076921/scratchpad/build/perfile/<file-slug>.md: PASS or FAIL, the check you ran and its output, and a numbered list of REAL problems (file:line, why it breaks a rule or behaviour, exact fix). No style nits. Return the same in under 120 words.
