# B0 — Reproducible Baseline

## Run controls

| Parameter | Unit | Planned | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- | --- | --- |
| Independent repeats | count | 3 | 3 | 3 | 3 |
| Calibration rates | iterations/s | 1, 5, 10 | 1, 5, 10 | 1, 5, 10 | 1, 5, 10 |
| Calibration duration per rate | s | 120 | 120 | 120 | 120 |
| Minimum warm-up | s | 120 | 120 | 120 | 120 |
| Measurement per repeat | s | 600 | 600 | 600 | 600 |
| JWT lifetime | s | 900 | — | — | — |
| Starter sellers | count | 2 | — | — | — |
| Starter members | count | 2 | — | — | — |
| Starter seller portions per checkout | count | 2 | — | — | — |
| Frozen R | iterations/s | — | 5 | 5 | 5 |
| Fixture seed | integer | — | 20261123 | 20261123 | 20261123 |
| Shipped operation count | count | 12 or 18 | 18 | 18 | 18 |
| Generator maximum VUs | count | — | 30 | 30 | 30 |
| App CPU quota | cores | — | host, uncapped | host, uncapped | host, uncapped |
| App memory limit | MiB | — | 1024 JVM heap | 1024 JVM heap | 1024 JVM heap |
| DB CPU quota | cores | — | 2 | 2 | 2 |
| DB memory limit | MiB | — | 2048 | 2048 | 2048 |
| Cache state | class | — | warm after 120 s | warm after 120 s | warm after 120 s |

## Diagnostic budgets

| Metric | Unit | Operator | Threshold | Class | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Read p95 | ms | <= | 300 | HYPOTHESIS | within | within | within |
| Write p95 | ms | <= | 800 | HYPOTHESIS | within | within | within |
| All-route p99 | ms | <= | 2000 | HYPOTHESIS | within | within | within |
| Unexpected failure rate | % | < | 1 | HYPOTHESIS | 0 | 0 | 0 |
| Invariant failures | count | = | 0 | REQUIRED | 0 | 0 | 0 |
| Dropped iterations at R | count | = | 0 | REQUIRED | 0 | 0 | 0 |

## Repeat manifest

| Run | Run ID | Implementation SHA | Script SHA | Contract SHA | Migration | JDK | Spring Boot | PostgreSQL | k6 | Fixture rows | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | b0-run-1-20261129T114900Z | f6ed5fc | b61251de | 22040545 | v2 | 21.0.12.1 | 3.5.16 | 18.6 | 2.3.0 | 1,000 members; 10,000 products; 50,000 historical orders | PASS |
| 2 | b0-run-2-20261129T190400Z | f6ed5fc | b61251de | 22040545 | v2 | 21.0.12.1 | 3.5.16 | 18.6 | 2.3.0 | same fixed fixture | PASS |
| 3 | b0-run-3-20261129T191800Z | f6ed5fc | b61251de | 22040545 | v2 | 21.0.12.1 | 3.5.16 | 18.6 | 2.3.0 | same fixed fixture | PASS |

## Evidence audit — 2026-11-29

The three ignored local result directories each contain `raw.json` and `summary.json`, but no run manifest, resource record, correctness report, fixture-reset record, PostgreSQL reconciliation, or artifact checksums. Their implementation/script/contract revisions, database target, and resource limits cannot be established. The earlier PostgreSQL test reports in `build/test-results/` are dated November 14–15 and do not establish the required correctness gate for these November 23 runs. No operation row or throughput/invariant row below is promoted to a valid measurement.

| Stored run | k6 iterations | Checks failed | Dropped iterations | k6 invariant failures | Unexpected failure rate | Unfiltered product p95 ms | Two-Seller checkout p95 ms | Journey p95 ms | Audit status |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 3,601 | 0 | 0 | 0 | 0% | 40.741 | 69.567 | 237 | BLOCKED |
| 2 | 3,601 | 0 | 0 | 0 | 0% | 33.024 | 61.245 | 202 | BLOCKED |
| 3 | 3,599 | 0 | 2 | 0 | 0% | 41.985 | 62.207 | 209 | BLOCKED |

These numbers are unverified k6 summary values, not baseline results. Run 3 also violates the required zero-dropped-iterations condition. Docker was unavailable at the time of this audit. The fresh baseline below supersedes these attempts; none of their numbers enters the measured matrix.

## Fresh baseline — 2026-11-29

Docker became available through the local runtime. `./gradlew test integrationTest checkoutRed` passed before execution. Calibration at 1/5/10 iterations/s showed zero drops at 1 and 5 for separate discovery and checkout workloads; both 10-iteration/s runs dropped iterations. A combined 5-iteration/s calibration with 10 preallocated and 30 maximum VUs completed 601 iterations with zero drops or failed checks. An earlier combined baseline attempt with a 10-VU ceiling was stopped during warm-up after seven drops and remains `BLOCKED`; it is not one of the three repeats above.

Each valid repeat used a fresh `marketplace_benchmark_b0` database, the same guarded fixture seed and script hash, a two-minute excluded warm-up, and ten-minute measurement. `docs/benchmark/results/<run-id>/` holds ignored local raw JSON, summary, manifest, and reconciliation. PostgreSQL reconciliation found 721 new orders including warm-up, two Seller portions and lines per order, a 1,442-unit stock decrease, no amount or audit mismatch, no duplicate keys, and no cart lines remaining in each repeat. The B1 investigation target is the 95.641–110.369 ms p95 range for `placeCodOrder/two_seller` (15.4% of the minimum), still inside the unapproved diagnostic write budget.

k6 used at most 8, 6 and 4 active VUs respectively against the 30-VU ceiling, with no dropped iterations; these are worker-headroom signals. Generator CPU/memory point samples were captured only for run 1, so the resource rows do not claim full-window maxima.

The run 2 and run 3 IDs were accidentally stamped with local-clock digits followed by `Z`; treat those IDs as opaque. Raw k6 setup points begin at 2026-11-29 12:04:32 UTC and 12:19:00 UTC respectively. The run 1 setup point begins at 11:49:22 UTC.

## Operation measurements

The offered/completed rates in this table are operation occurrences per second over the 600-second measurement window; the combined journey itself was offered at 5 iterations/s. Cursor variants make two requests per discovery iteration. Response KiB was not captured by the custom trends and remains unmeasured.

| Wave | Scenario | Operation | Variant | Run | Samples | Offered iter/s | Completed iter/s | p50 ms | p95 ms | p99 ms | Max ms | Success | Expected 409 | Unexpected | Timeout | Response KiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| initial | BM-01 | listCategories | default | 1 | 2400 | 4 | 4 | 6.958 | 12.895 | 23.812 | 129.858 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listCategories | default | 2 | 2400 | 4 | 4 | 6.58 | 10.559 | 18.475 | 175.906 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listCategories | default | 3 | 2400 | 4 | 4 | 6.854 | 12.249 | 23.849 | 91.109 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | unfiltered | 1 | 2400 | 4 | 4 | 31.482 | 50.575 | 69.947 | 271.827 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | unfiltered | 2 | 2400 | 4 | 4 | 29.662 | 49.732 | 68.424 | 316.497 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | unfiltered | 3 | 2400 | 4 | 4 | 32.659 | 52.516 | 76.962 | 362.118 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | category_filter | 1 | 2400 | 4 | 4 | 31.331 | 53.25 | 70.761 | 140.387 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | category_filter | 2 | 2400 | 4 | 4 | 32.588 | 53.045 | 67.169 | 312.438 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | category_filter | 3 | 2400 | 4 | 4 | 31.281 | 50.75 | 74.856 | 225.096 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | common_search | 1 | 2400 | 4 | 4 | 33.439 | 52.452 | 69.715 | 154.792 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | common_search | 2 | 2400 | 4 | 4 | 32.138 | 48.512 | 65.633 | 214.581 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | common_search | 3 | 2400 | 4 | 4 | 32.853 | 51.772 | 68.512 | 152.022 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | rare_search | 1 | 2400 | 4 | 4 | 27.399 | 44.281 | 60.889 | 123.105 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | rare_search | 2 | 2400 | 4 | 4 | 25.884 | 40.467 | 57.591 | 289.491 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | rare_search | 3 | 2400 | 4 | 4 | 28.729 | 44.016 | 62.583 | 185.5 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | no_result_search | 1 | 2400 | 4 | 4 | 15.697 | 27.154 | 41.991 | 160.009 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | no_result_search | 2 | 2400 | 4 | 4 | 15.198 | 23.915 | 36.104 | 181.479 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | no_result_search | 3 | 2400 | 4 | 4 | 16.169 | 25.971 | 42.386 | 133.925 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | cursor_limit_20 | 1 | 4800 | 8 | 8 | 26.985 | 45.585 | 64.143 | 179.451 | 4800 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | cursor_limit_20 | 2 | 4800 | 8 | 8 | 25.664 | 40.553 | 57.905 | 339.073 | 4800 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | cursor_limit_20 | 3 | 4800 | 8 | 8 | 27.041 | 44.75 | 66.635 | 191.983 | 4800 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | cursor_limit_100 | 1 | 4800 | 8 | 8 | 41.139 | 64.517 | 88.231 | 412.91 | 4800 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | cursor_limit_100 | 2 | 4800 | 8 | 8 | 40.1 | 62.003 | 76.745 | 429.654 | 4800 | 0 | 0 | 0 | — |
| initial | BM-01 | listProducts | cursor_limit_100 | 3 | 4800 | 8 | 8 | 41.578 | 63.754 | 85.158 | 237.852 | 4800 | 0 | 0 | 0 | — |
| initial | BM-01 | getProduct | default | 1 | 2400 | 4 | 4 | 16.561 | 27.728 | 39.903 | 87.417 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | getProduct | default | 2 | 2400 | 4 | 4 | 16.398 | 26.57 | 37.877 | 109.244 | 2400 | 0 | 0 | 0 | — |
| initial | BM-01 | getProduct | default | 3 | 2400 | 4 | 4 | 16.723 | 27.33 | 42.011 | 237.737 | 2400 | 0 | 0 | 0 | — |
| initial | BM-04 | placeCodOrder | two_seller | 1 | 601 | 1.002 | 1.002 | 72.977 | 110.369 | 150.931 | 219.95 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | placeCodOrder | two_seller | 2 | 601 | 1.002 | 1.002 | 70.32 | 95.641 | 124.824 | 205.288 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | placeCodOrder | two_seller | 3 | 601 | 1.002 | 1.002 | 74.918 | 108.048 | 147.388 | 179.325 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | getOwnOrder | after_checkout | 1 | 601 | 1.002 | 1.002 | 23.141 | 38.836 | 59.328 | 88.386 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | getOwnOrder | after_checkout | 2 | 601 | 1.002 | 1.002 | 22.586 | 32.955 | 42.595 | 53.233 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | getOwnOrder | after_checkout | 3 | 601 | 1.002 | 1.002 | 23.219 | 40.067 | 51.931 | 344.17 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | checkout_journey | two_seller | 1 | 601 | 1.002 | 1.002 | 237 | 348 | 456 | 807 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | checkout_journey | two_seller | 2 | 601 | 1.002 | 1.002 | 230 | 305 | 369 | 945 | 601 | 0 | 0 | 0 | — |
| initial | BM-04 | checkout_journey | two_seller | 3 | 601 | 1.002 | 1.002 | 241 | 326 | 473 | 625 | 601 | 0 | 0 | 0 | — |
| initial | BM-05 | placeCodOrder | same_key_same_body | 1 | 601 | 1.002 | 1.002 | 25.048 | 38.953 | 62.094 | 124.75 | 601 | 0 | 0 | 0 | — |
| initial | BM-05 | placeCodOrder | same_key_same_body | 2 | 601 | 1.002 | 1.002 | 23.919 | 34.763 | 52.066 | 145.465 | 601 | 0 | 0 | 0 | — |
| initial | BM-05 | placeCodOrder | same_key_same_body | 3 | 601 | 1.002 | 1.002 | 25.974 | 40.252 | 60.72 | 129.989 | 601 | 0 | 0 | 0 | — |
| initial | BM-05 | placeCodOrder | same_key_changed_body_409 | 1 | 601 | 1.002 | 1.002 | 14.112 | 21.075 | 29.521 | 39.024 | 0 | 601 | 0 | 0 | — |
| initial | BM-05 | placeCodOrder | same_key_changed_body_409 | 2 | 601 | 1.002 | 1.002 | 13.509 | 21.137 | 33.112 | 186.939 | 0 | 601 | 0 | 0 | — |
| initial | BM-05 | placeCodOrder | same_key_changed_body_409 | 3 | 601 | 1.002 | 1.002 | 14.416 | 21.215 | 31.88 | 41.427 | 0 | 601 | 0 | 0 | — |
| later | BM-02 | logIn | separate_auth | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-02 | logIn | separate_auth | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-02 | logIn | separate_auth | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-02 | registerMember | unique_identity | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-02 | registerMember | unique_identity | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-02 | registerMember | unique_identity | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | getOwnCart | member | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | getOwnCart | member | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | getOwnCart | member | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | setCartLine | normal_edit | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | setCartLine | normal_edit | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | setCartLine | normal_edit | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | removeCartLine | normal_edit | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | removeCartLine | normal_edit | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | removeCartLine | normal_edit | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | logIn | guest_cart_merge | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | logIn | guest_cart_merge | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | logIn | guest_cart_merge | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | setCartLine | stale_version_409 | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | setCartLine | stale_version_409 | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-03 | setCartLine | stale_version_409 | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | listOwnCheckoutAddresses | owned | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | listOwnCheckoutAddresses | owned | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | listOwnCheckoutAddresses | owned | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | createOwnCheckoutAddress | unique_address | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | createOwnCheckoutAddress | unique_address | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | createOwnCheckoutAddress | unique_address | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | listOwnOrders | cursor | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | listOwnOrders | cursor | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-04 | listOwnOrders | cursor | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | cancelUnpaidOrder | normal | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | cancelUnpaidOrder | normal | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | cancelUnpaidOrder | normal | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | listOwnSellerOrders | owned | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | listOwnSellerOrders | owned | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | listOwnSellerOrders | owned | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | markOwnOrderPaid | normal | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | markOwnOrderPaid | normal | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-07 | markOwnOrderPaid | normal | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-08 | getOwnProduct | owned | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-08 | getOwnProduct | owned | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-08 | getOwnProduct | owned | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-08 | updateOwnStock | normal | 1 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-08 | updateOwnStock | normal | 2 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| later | BM-08 | updateOwnStock | normal | 3 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |

## Throughput and invariants

| Run | Offered iter/s | Completed iter/s | Requests/s | Dropped | Generator CPU % | Generator memory % | App CPU % | App memory % | DB CPU % | DB memory % | Created orders | Duplicate orders | Stock delta units | Cart mismatch | Seller portion mismatch | Amount mismatch | Audit mismatch | Replay snapshot mismatch | Assertion failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 5 | 5 | 51.69 | 0 | 32.8 point sample | — | 27.3 point sample | — | 33.05 point sample | 372.2 MiB / 2 GiB | 721 | 0 | 1442 | 0 | 0 | 0 | 0 | 0 response checks failed | 0 |
| 2 | 5 | 5 | 51.68 | 0 | — | — | 26.5 point sample | 305 MiB RSS | — | — | 721 | 0 | 1442 | 0 | 0 | 0 | 0 | 0 response checks failed | 0 |
| 3 | 5 | 5 | 51.66 | 0 | — | — | 23.3 point sample | 217 MiB RSS | — | — | 721 | 0 | 1442 | 0 | 0 | 0 | 0 | 0 response checks failed | 0 |
