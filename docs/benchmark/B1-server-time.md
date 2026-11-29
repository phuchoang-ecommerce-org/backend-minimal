# B1 — Explain Server Time

## Entry decision — 2026-11-29

The older stored B0 attempts remain `BLOCKED`, but [three fresh B0 repeats](./B0-baseline.md#fresh-baseline--2026-11-29) passed. B1 targets BM-04 `placeCodOrder/two_seller`: its p95 was 110.369, 95.641 and 108.048 ms, a 15.4% range relative to the minimum despite unchanged fixture, rate and resource controls. The write latency budget is still an unapproved diagnostic hypothesis. B1 uses the same 5-iteration/s combined workload and 20% checkout mix to explain this variation with private Actuator/Micrometer and PostgreSQL signals.

## Repeat manifest

| Variant | Run | Run ID | Implementation SHA | Script SHA | Fixture seed | Migration | JDK | PostgreSQL | k6 | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| diagnostic | 1 | b1-run-1-20261129T125300Z | f6ed5fc + local B1 diff | 4c208479 | 20261123 | v2 | 21.0.12.1 | 18.6 | 2.3.0 | INCONCLUSIVE |
| diagnostic | 2 | b1-run-2-20261129T130800Z | same B1 diff | 4c208479 | 20261123 | v2 | 21.0.12.1 | 18.6 | 2.3.0 | INCONCLUSIVE |
| diagnostic | 3 | b1-run-3-20261129T132500Z | same B1 diff | 4c208479 | 20261123 | v2 | 21.0.12.1 | 18.6 | 2.3.0 | INCONCLUSIVE |

## Trigger and control

| Field | Unit | Value |
| --- | --- | --- |
| Source scenario ID | ID | BM-04 / placeCodOrder / two_seller |
| B0 baseline run ID | ID | b0-run-1-20261129T114900Z; b0-run-2-20261129T190400Z; b0-run-3-20261129T191800Z |
| Frozen offered rate | iterations/s | 5 |
| Fixture seed | integer | 20261123 |
| Measurement window | s | 600 |
| Independent repeats | count | 3 |
| Unexpected failure budget | % | <1 |
| Invariant failure budget | count | 0 |

## Aligned diagnostic windows

HTTP p95/p99 and samples are the checkout operation's k6 measurements. CPU, heap, threads, and pool values are maxima of 15-second samples inside the 600-second k6 measurement window; GC total is the counter delta over that window. An em dash means the metric was not measured, not zero.

| Run | HTTP samples | HTTP p95 ms | HTTP p99 ms | App CPU % | Allocation MiB/s | Heap used MiB | GC pause p95 ms | GC pause total ms | Live threads | Pool active max | Pool pending max | Pool timeout count | Pool acquire p95 ms | SQL exec p95 ms | DB lock wait p95 ms | Unexpected % | Invariant failures | Clock offset ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 600 | 93.988 | 128.001 | 8.35 | — | 259.4 | — | 141 | 40 | 3 | 0 | 0 | — | — | — | 0 | 0 | — |
| 2 | 600 | 95.792 | 132.850 | 7.92 | — | 260.8 | — | 113 | 40 | 3 | 0 | 0 | — | — | — | 0 | 0 | — |
| 3 | 600 | 107.234 | 184.990 | 7.96 | — | 260.2 | — | 145 | 40 | 2 | 0 | 0 | — | — | — | 0 | 0 | — |

## Hypothesis measurements

| Run | CPU sampled % | Allocation sampled % | Pool wait share % | SQL share % | Lock wait share % | Unattributed share % |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | — | — | — | — | — | — |
| 2 | — | — | — | — | — | — |
| 3 | — | — | — | — | — | — |

## Diagnostic decision

All three runs used the fixed B0 rate of 5 iterations/s with 20% checkout, 10 preallocated/30 maximum VUs, a fresh named disposable database, and the same synthetic fixture plus one Admin actor for private metrics access. Each completed 3,600 iterations with zero drops, failed checks, unexpected failures, or PostgreSQL reconciliation mismatches. Each reconciliation found 720 new orders including warm-up, a matching 1,440-unit stock decrement, and zero Seller-portion, line, amount, audit, duplicate-key, or remaining-cart mismatch.

Checkout p95 ranged from 93.988 to 107.234 ms (14.1% relative to the minimum), so the B0 variation remains observable. The aligned 15-second metric samples cover each 600-second measurement window: 40, 39, and 40 samples. Sampled CPU, heap, GC total, active/pending pool connections, and pool timeouts show no CPU, GC, or connection-pool saturation. A 241 ms GC pause observed before run 3's measurement window cannot explain its measured p95. SQL execution, database lock wait, allocation rate, and per-request pool-acquire percentiles were not instrumented; no server-time share or code hotspot is established. Status is `INCONCLUSIVE`, not a pass or optimization finding. The next targeted investigation is PostgreSQL query/lock timing for BM-04 under the same workload, followed by an instrumented control if code changes are proposed.
