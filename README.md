# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/YubaiNya/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/YubaiNya/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks pre-token DeFi protocols by implied token value, priced off the market itself: each category's multiple is the median market-cap-to-TVL ratio of its live-token protocols, read from the same snapshot. 198 protocols scored, every one with a seven-step farm plan, on a sortable, filterable dashboard with a model sandbox that re-ranks the board live.

## Run it

```sh
# the grader mounts the sealed snapshot at /input/snapshot.json:
node main.ts

# locally, with a snapshot file:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

The program writes `board.json`, `data.js`, `dashboard/` and `screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`), then `dossier.json`. Node 22 or later, standard library only, no install.

---

<sub>Entered on [make.fun](https://make.fun/?ref=9hv0996s&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
