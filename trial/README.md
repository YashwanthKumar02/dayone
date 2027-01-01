# Does Day One help? A trial you can run in an afternoon

6 to 10 freshers fix the same bug in a project they have never seen. Half have Day One. You compare how long a correct fix takes
and how many questions they ask. **No results exist yet.** Until you have run this, don't claim that Day One saves time.

## Before

1. Get [dropline](https://github.com/YashwanthKumar02/dropline), then make the two folders. Both have the same bug and no git history,
   because the history would show the answer:

   ```
   node trial/make.js <dropline folder> <new folder>
   ```

2. On each computer: Node 22, VS Code, one of the two folders, and `npm ci` run in it. Install Day One only for the folder `with-dayone`.
   Its guide and reports are already in `.dayone`, so nobody needs a Claude account.
3. Choose people who know some JavaScript or TypeScript and have not seen dropline. Don't choose people who helped build Day One.
4. Ask each person to read and agree to [for-participants.md](for-participants.md).
5. Put people in pairs of similar experience, and toss a coin in each pair for who gets Day One. Don't let anyone choose.

## The rule on AI

The fair question is whether Day One beats what people do today. So decide one rule for **everyone** and write it down: either nobody
uses another AI tool, or everybody may use the same one. The first is simpler to run. The second says more about real work.

## During

- Give the task text, start the clock, and stop after 90 minutes.
- Answer questions about the project as a helpful colleague would, and count each one. Questions about the trial itself don't count.
- Don't hint, and don't say which folder you think is better.
- When someone says they are done, check the fix (below). If it is wrong, say only "not yet" and let the clock run.

## Is the fix correct?

Keep this away from participants. In `api/src/checkout.ts`, the update that confirms a reservation must also remove `expiresAt`.
Without that, DynamoDB deletes the bought reservation when the hold time passes, and the user can reserve and buy again.

- Correct: the confirmed reservation no longer has `expiresAt`, and `npm test` in `api` passes.
- Also correct: any other change that keeps a bought reservation from ever expiring.
- Not correct: a check only in the web page, a longer hold, or blocking by order in a way that still loses the reservation.

## After

Fill in one row per person in `results.csv`: `person` is a number, not a name; `group` is `dayone` or `without`; `fixed` is `yes` or `no`.

```
node trial/score.js trial/results.csv
```

Ask everyone two things and write down the answers: what slowed you down most, and what did you look at first?

## What this can't tell you

One bug in one project with a few people shows a large effect or none at all. It can't show a small one. You know who has Day One
while you answer questions, which can sway you, so ask someone else to do it if you can. The guide and reports
in `trial/dayone` were written by AI from the folder with the bug in it. One report, "What happens when it breaks", found this
exact bug, so it was left out. The guide had
worked it out too, and three entries about it were removed. The trial measures finding your way, not being told the answer.
