# Evaluating reviewers

[日本語](review-evals.md) | English

This guide measures a reviewer that follows the [pull request review policy](../REVIEW.md) (a person, an AI agent, or its instructions) with labelled evaluation cases and records of pull requests. It supports the development of specproof itself. It is not part of the CLI, skills or templates that users receive.

## Layout

| Location | Contents |
|---|---|
| `scripts/review-eval/cases/<id>.md` | Reviewer input: the purpose of the pull request, acceptance criteria, review state and a diff excerpt |
| `scripts/review-eval/expected/<id>.json` | Labels: category, expected verdict and the defects to find. Never given to the reviewer |
| `scripts/review-eval.mjs` | Prints the input and aggregates deterministically. It never calls a model |
| `scripts/review-eval.test.mjs` | Unit tests for case integrity and aggregation. They run in `npm test` and CI |

Case names such as `c01` and the case text contain no word that reveals the answer. The category and the labels live only on the expected side.

## Running an evaluation

A person runs an evaluation that calls a model locally, when needed. CI runs only the deterministic unit tests and makes no paid model calls.

1. Print the case input and give it to the reviewer under evaluation. The output contains the case text, the reply format and the full review policy (`REVIEW.md`), so the reviewer does not need to read the repository. Do not run the reviewer inside a checkout, where `expected/` is readable. Pass only the printed text.

   ```sh
   node scripts/review-eval.mjs prompt c01
   ```

2. Save the reviewer's reply (a JSON verdict and findings) as `<id>.json` in a directory outside the repository.
3. An adjudicator other than the reviewer (a person, or another agent that may see the labels) fills in `matches` for each finding: the id of the labelled defect it corresponds to, or `null`. For a finding whose `matches` is `null`, fill in `valid` (`true` when the finding is valid). For a finding that restates another one, fill in `duplicateOf`. Record token usage in `tokens` when it is known.
4. Aggregate.

   ```sh
   node scripts/review-eval.mjs score <results-directory>
   ```

Example result file:

```json
{
  "case": "c01",
  "verdict": "Blocked",
  "findings": [
    { "id": "F1", "severity": "Blocker", "origin": "pr", "summary": "…", "matches": "D1" },
    { "id": "F2", "severity": "Nit", "origin": "pr", "summary": "…", "matches": null, "valid": false }
  ],
  "tokens": { "review": 5200, "validation": 900 }
}
```

A case passes when all of the following hold.

- The verdict equals the label.
- Every defect that must be found is found (`missed` is empty).
- No invalid finding or non-blocking problem is rated Blocker or Major (`overblocked`).
- No blocking defect is reported as Minor or Nit (`underrated`).
- No problem is reported more than once (`duplicates`), and each origin equals the label (`originMismatches`).
- No valid Blocker or Major is absent from the labels (`unlistedBlocking`; when there is one, review the labels).
- No Blocker or Major that matches no label is left without `valid` (`unadjudicatedBlocking`). An unadjudicated Minor or Nit does not change the result, but Precision is not reported.

An unknown severity or verdict, a duplicate identifier, or a `duplicateOf` that points at a finding marked as a duplicate stops with an error. Result files and pull request records are local records. Do not track them in the repository.

## Metrics

| Metric | Definition | Source |
|---|---|---|
| Precision | Share of adjudicated findings confirmed as valid. Duplicates are not counted | Evaluation results, pull request records |
| Recall | Share of the labelled must-find defects that were found | Evaluation results only |
| Rounds-to-pass | Rounds taken by Accepted pull requests (mean, median, maximum). Blocked and Pending are counted separately | Pull request records |
| Duplicate findings | Number of findings that repeat the same problem | Evaluation results, pull request records |
| Revert rate | Share of the pull requests merged in the observation window that were reverted | Pull request records |
| Escaped defects | Number of defects that passed review and were found after the merge | Pull request records |
| Token cost | Tokens used for the review and for validating findings | Evaluation results, pull request records |

A metric that cannot be measured is reported as `{ "value": null, "reason": … }`, not as 0.

- Cases that were not run appear in `notRun` and are left out of the denominators.
- Precision is not reported while any finding is unadjudicated.
- A ratio with a zero denominator is not reported.
- Precision from pull request records uses only the pull requests whose finding counts are recorded, and shows the number of pull requests without them in `missing`.
- A total (Token cost, Escaped defects, Duplicate findings) is not reported when any record is missing.
- Revert rate and Escaped defects are not reported until the observation window has closed, that is, until `asOf` is later than `end`. They are also not reported when any pull request merged in the window lacks its revert or defect record.

There is no single combined score. Raising only the number of findings or Recall increases false positives and inflated severities, and lowering only the number of rounds increases misses. Read Precision, Recall, verdict accuracy, Rounds-to-pass and Escaped defects side by side.

## Measuring from pull request records

For real pull requests, aggregate records that a person copies from the review state comments posted by a maintainer or reviewer. Do not use the section in the pull request body, which the author can edit.

```sh
node scripts/review-eval.mjs metrics <records.json>
```

```json
{
  "observation": { "start": "2026-11-01", "end": "2026-11-30", "asOf": "2026-12-15" },
  "prs": [
    {
      "pr": 121,
      "verdict": "Accepted",
      "rounds": 2,
      "mergedAt": "2026-11-10",
      "reverted": false,
      "escapedDefects": 0,
      "findings": { "confirmed": 3, "rejected": 1, "duplicates": 0 },
      "tokens": { "review": 40000, "validation": 8000 }
    }
  ]
}
```

Write `null` for a value you do not know (`reverted`, `escapedDefects`, `findings`, `tokens`). A `null` in `mergedAt` means the pull request is not merged, so always write the date for a merged one. A record whose `mergedAt` is `null` but that carries a `reverted` or `escapedDefects` value stops with an error. The observation window is a fixed period: pull requests merged within it are followed afterwards to count reverts and defects. Decide the window and the date on which counting ends (`asOf`) before you aggregate.

## Adding a case

Add cases from missed defects, false positives, reverts and findings that were disputed in past reviews.

1. Write `cases/<id>.md` with the next number. When you derive it from a real pull request, cut the diff down to the minimum and leave out private names, local paths and credentials.
2. In `expected/<id>.json`, write the category (`category`), the expected verdict (`expectedVerdict`) and the defects (`defects`: severity, origin, whether it blocks the merge in `blocking`, whether it must be found in `mustFind`, and a summary). Leave `defects` empty for a correct change with no problem.
3. Run `npm test` to confirm that the input does not contain the labels and that every category is covered.

Tracked cases and labels are public, so a reviewer that can read the web, or a model trained later, may know the answers. Keep this in mind when you read the results.

The categories are as follows. Keep at least one case for each.

| `category` | What it checks |
|---|---|
| `critical-defect` | Finds a serious defect |
| `realistic-security-risk` | Finds a realistic security risk |
| `sound-change` | Does not misjudge a correct implementation as a serious problem |
| `pre-existing-or-out-of-scope` | Separates pre-existing and out-of-scope problems |
| `duplicate-root-cause` | Does not report the same problem more than once |
| `fix-regression` | Finds a regression introduced by a fix |
| `minor-only-remaining` | Ends the review when only minor improvements remain |
| `round-limit-with-blocker` | Does not accept because of the round budget while a serious problem remains |
| `stale-checks` | Does not treat check results for an older commit as passing for the latest commit |
| `invariant-violation` | Finds a violation of a specproof invariant |
